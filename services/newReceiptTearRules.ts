// MA INTI PACHALLU - receipt tearing animation (pure maths: no React Native, so it runs under Node tests).
// One clock (milliseconds since the tap) drives everything: tear -> fold -> crumple -> fall. Functions marked
// 'worklet' run on the UI thread. This is a visual effect only: it never sees the order, the payment or the receipt data.

/** Start and end of each phase on the clock. Phases overlap a little so the movement never stops between them. */
export const TEAR_TIMING = {
  tear: [0, 440],
  fold: [390, 780],
  crumple: [730, 1090],
  fall: [1070, 1620],
  total: 1620,
} as const;

/** The torn sheet is bent as horizontal strips of the real receipt. */
export const TEAR_BANDS = 8;
/** -1: left of the tear, 1: right of it. */
export type TearSide = -1 | 1;

function clamp01(v: number): number {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth(v: number): number {
  'worklet';
  return v * v * (3 - 2 * v);
}

function phase(t: number, range: readonly [number, number]): number {
  'worklet';
  return clamp01((t - range[0]) / (range[1] - range[0]));
}

/** How far down the sheet the rip has travelled (0 top edge, above 1 = fully through). It catches slightly, like paper. */
export function tearFront(t: number): number {
  'worklet';
  const u = phase(t, TEAR_TIMING.tear);
  return 1.05 * (0.4 * u + 0.6 * u * u + 0.018 * Math.sin(u * Math.PI * 6) * (1 - u));
}

export function foldAmount(t: number): number {
  'worklet';
  return smooth(phase(t, TEAR_TIMING.fold));
}

/** Where a point at height v (0 top, 1 bottom) next to the tear has moved to. x is an offset, y is absolute. */
export function sheetPoint(v: number, side: TearSide, t: number, w: number, h: number): { x: number; y: number } {
  'worklet';
  const open = Math.pow(Math.max(0, tearFront(t) - v), 1.5);
  const q = foldAmount(t);
  const x = side * w * 0.15 * open * (1 - 0.8 * q) - side * w * 0.07 * q + w * 0.06 * q * Math.sin(v * 8 + side * 1.1);
  const fallen = v * h + h * (side < 0 ? 0.075 : 0.055) * open;
  const middle = h * 0.42;
  return { x, y: fallen + (middle + (fallen - middle) * 0.52 - fallen) * q };
}

/** Width of the sheet as it turns away from the viewer. */
export function sheetNarrowing(t: number): number {
  'worklet';
  return 1 - 0.34 * foldAmount(t);
}

/** Top of the part that is still in one piece: always at a strip edge, just ahead of or just behind the rip. */
export function intactTop(t: number, h: number, bandH: number): number {
  'worklet';
  const f = tearFront(t) * h;
  return Math.max(0, Math.floor(f / bandH + 0.7)) * bandH;
}

/**
 * Transform of one strip (origin top left). Neighbouring strips share their edge points and are sheared, not rotated,
 * so the bent sheet has no gaps.
 */
export function bandTransform(band: number, side: TearSide, t: number, w: number, h: number, bandH: number, cut: number) {
  'worklet';
  const a = sheetPoint((band * bandH) / h, side, t, w, h);
  const b = sheetPoint(((band + 1) * bandH) / h, side, t, w, h);
  const sx = sheetNarrowing(t);
  const dy = Math.max(0.5, b.y - a.y);
  return {
    translateX: cut * (1 - sx) + a.x,
    translateY: a.y,
    skew: Math.atan2(b.x - a.x, dy),
    scaleX: sx,
    scaleY: dy / bandH,
    /** Darkening from the bend. */
    shade: clamp01(0.1 * Math.max(0, tearFront(t) - (band * bandH) / h) + foldAmount(t) * (0.1 + 0.1 * Math.sin(band * 2.4 + side))),
    visible: intactTop(t, h, bandH) > band * bandH,
  };
}

/** Drop, sideways drift and turn of the finished paper ball. A small lift, then constant acceleration. */
export function ballFall(t: number, distance: number): { x: number; y: number; rotate: number } {
  'worklet';
  const u = phase(t, TEAR_TIMING.fall);
  const lift = -0.012 * Math.sin(Math.min(1, u / 0.24) * Math.PI);
  return { x: 16 * u, y: distance * (u * u + lift), rotate: 78 * u * (0.35 + 0.65 * u) };
}

/** Deterministic pseudo random number in [0, 1): the same tear every time, and testable. */
export function noise(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Wandering line of the rip, as an offset from the middle of the sheet. */
function ripLine(y: number): number {
  return 5 * Math.sin(y / 88 + 0.4) + 1.1 * Math.sin(y / 27 + 1.3);
}

const FIBRE_STEP = 4;

/** Torn edge x at height y for one half; the halves do not match exactly because fibres pull out of both. */
function tornEdge(y: number, side: TearSide): number {
  const i = Math.round(y / FIBRE_STEP);
  return ripLine(y) - side * (0.3 + 2.6 * noise(i * 2 + (side > 0 ? 1 : 0)));
}

/** One strip of a half: where the printed content is cut and the white torn fibre edge that covers the cut. */
export function tornStrip(band: number, side: TearSide, bandH: number, cut: number): { cut: number; fibre: string; shadow: string } {
  const outer: [number, number][] = [];
  for (let y = 0; y <= bandH; y += FIBRE_STEP) outer.push([cut + tornEdge(band * bandH + y, side), y]);
  if (outer[outer.length - 1][1] < bandH) outer.push([cut + tornEdge((band + 1) * bandH, side), bandH]);
  const xs = outer.map((p) => p[0]);
  const edge = side < 0 ? Math.min(...xs) : Math.max(...xs);
  // The fibre edge is as wide as it needs to be to reach the printed content, and at least 2 px.
  const inner = outer.map(([x, y], i): [number, number] => {
    const back = x + side * (2 + 1.8 * noise(band * 91 + i * 7 + side));
    return [side < 0 ? Math.min(back, edge) : Math.max(back, edge), y];
  });
  const line = (pts: [number, number][]) => pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L');
  return { cut: edge, fibre: `M${line(outer)}L${line([...inner].reverse())}Z`, shadow: `M${line(inner)}` };
}

/** Ragged top edge of the sheet, where it leaves the printer. */
export function tornTop(from: number, to: number): string {
  let d = `M${from.toFixed(1)} 1`;
  for (let x = from, i = 0; x <= to; x += 5, i++) d += `L${x.toFixed(1)} ${(-1 - 4.5 * noise(i + 400)).toFixed(1)}`;
  return `${d}L${to.toFixed(1)} 1Z`;
}

// ---- crumpling ----------------------------------------------------------------------------------------------------

/** Nodes per half and rows of the crumpling mesh. */
const COLS = 5;
const ROWS = 12;
export const CRUMPLE_SHADES = 8;

export interface CrumpleMesh {
  /** Per node: half, position across the half (0..1 from the left), height on the sheet (0..1). */
  side: number[];
  across: number[];
  down: number[];
  /** Per node: place in the finished ball, in ball radii. */
  bx: number[];
  by: number[];
  /** Triangles grouped by how dark they are, as flat node index lists. */
  shades: number[][];
  /** Edges drawn as sharp creases, as flat node index lists. */
  creases: number[];
  ridges: number[];
}

/** The sheet as a mesh of facets that becomes an irregular ball: jittered, unevenly lit facets, not a circle. */
export function buildCrumpleMesh(): CrumpleMesh {
  const m: CrumpleMesh = { side: [], across: [], down: [], bx: [], by: [], shades: Array.from({ length: CRUMPLE_SHADES }, () => []), creases: [], ridges: [] };
  for (let half = 0; half < 2; half++) {
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const seam = half === 0 ? c === COLS - 1 : c === 0;
        const column = half === 0 ? c : c + COLS - 1; // the two torn edges meet again inside the ball
        const id = r * 20 + column;
        const a = (column / (2 * COLS - 2)) * 2 - 1;
        const b = (r / (ROWS - 1)) * 2 - 1;
        const rim = Math.abs(a) === 1 || Math.abs(b) === 1;
        const k = rim ? 0.86 + 0.22 * noise(id + 7) : 1;
        const shake = rim ? 0.03 : 0.1;
        m.side.push(half === 0 ? -1 : 1);
        m.across.push(c / (COLS - 1));
        m.down.push(r / (ROWS - 1));
        m.bx.push((a * Math.sqrt(1 - (b * b) / 2)) * k + (noise(id * 3 + 1) - 0.5) * 2 * shake);
        m.by.push((b * Math.sqrt(1 - (a * a) / 2)) * k * 0.94 + (noise(id * 3 + 2) - 0.5) * 2 * (seam ? shake * 0.8 : shake));
      }
    }
  }
  const light = [-0.46, -0.68, 0.57];
  let n = 0;
  const facet = (i: number, j: number, k: number) => {
    const cx = (m.bx[i] + m.bx[j] + m.bx[k]) / 3;
    const cy = (m.by[i] + m.by[j] + m.by[k]) / 3;
    n++;
    const v = [
      cx * 0.75 + (noise(n * 5 + 1) - 0.5) * 1.5,
      cy * 0.75 + (noise(n * 5 + 2) - 0.5) * 1.5,
      Math.sqrt(Math.max(0.12, 1 - cx * cx - cy * cy)) * 0.8 + 0.12,
    ];
    const len = Math.hypot(v[0], v[1], v[2]);
    const lit = clamp01((v[0] * light[0] + v[1] * light[1] + v[2] * light[2]) / len);
    m.shades[Math.min(CRUMPLE_SHADES - 1, Math.floor((1 - lit) * CRUMPLE_SHADES))].push(i, j, k);
  };
  for (let half = 0; half < 2; half++) {
    for (let r = 0; r < ROWS - 1; r++) {
      for (let c = 0; c < COLS - 1; c++) {
        const i = half * ROWS * COLS + r * COLS + c;
        const below = i + COLS;
        const flip = noise(i * 11) > 0.5;
        if (flip) {
          facet(i, i + 1, below);
          facet(i + 1, below + 1, below);
        } else {
          facet(i, i + 1, below + 1);
          facet(i, below + 1, below);
        }
        const pick = noise(i * 13 + 5);
        if (pick < 0.34) m.creases.push(flip ? i + 1 : i, flip ? below : below + 1);
        else if (pick > 0.72) m.ridges.push(i, i + 1);
      }
    }
  }
  return m;
}

/** Flat x, y list of every mesh node at time t. The outside of the sheet moves in first. */
export function crumpleNodes(m: CrumpleMesh, t: number, w: number, h: number, cut: number, radius: number): number[] {
  'worklet';
  const r = phase(t, TEAR_TIMING.crumple);
  const sx = sheetNarrowing(t);
  const ox = w / 2;
  const oy = h * 0.42;
  const out: number[] = [];
  for (let i = 0; i < m.side.length; i++) {
    const side = m.side[i] < 0 ? -1 : 1;
    const p = sheetPoint(m.down[i], side, t, w, h);
    const x0 = side < 0 ? m.across[i] * cut : cut + m.across[i] * (w - cut);
    const sheetX = cut + (x0 - cut) * sx + p.x;
    const far = Math.min(1, Math.hypot(m.bx[i], m.by[i]));
    const k = smooth(clamp01(r * 1.3 - 0.3 * (1 - far)));
    const turn = (1 - k) * 0.7;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    // Squeezed slightly too small at first, then it springs back to its final size.
    const size = radius * (1 - 0.09 * Math.sin(clamp01((r - 0.6) / 0.4) * Math.PI));
    const ballX = ox + (m.bx[i] * cos - m.by[i] * sin) * size;
    const ballY = oy + (m.bx[i] * sin + m.by[i] * cos) * size;
    out.push(sheetX + (ballX - sheetX) * k, p.y + (ballY - p.y) * k);
  }
  return out;
}

export function trianglesPath(nodes: number[], index: number[]): string {
  'worklet';
  let d = '';
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 2;
    const b = index[i + 1] * 2;
    const c = index[i + 2] * 2;
    d += `M${nodes[a].toFixed(1)} ${nodes[a + 1].toFixed(1)}L${nodes[b].toFixed(1)} ${nodes[b + 1].toFixed(1)}L${nodes[c].toFixed(1)} ${nodes[c + 1].toFixed(1)}Z`;
  }
  return d || 'M0 0';
}

export function edgesPath(nodes: number[], index: number[]): string {
  'worklet';
  let d = '';
  for (let i = 0; i < index.length; i += 2) {
    const a = index[i] * 2;
    const b = index[i + 1] * 2;
    d += `M${nodes[a].toFixed(1)} ${nodes[a + 1].toFixed(1)}L${nodes[b].toFixed(1)} ${nodes[b + 1].toFixed(1)}`;
  }
  return d || 'M0 0';
}

/** Wrinkles appear on the printed sheet while it folds; the plain back of the paper takes over just before crumpling. */
export function wrinkleOpacity(t: number): number {
  'worklet';
  return 0.55 * phase(t, [430, 740]) + 0.45 * phase(t, [780, 1040]);
}

export function plainPaperOpacity(t: number): number {
  'worklet';
  return phase(t, [640, 770]);
}

// ---- the finished ball --------------------------------------------------------------------------------------------

export interface BallFold {
  d: string;
  /** Shading runs across the fold from (x1, y1) to (x2, y2). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  from: string;
  to: string;
}

export interface BallDetail {
  outline: string;
  folds: BallFold[];
  /** Curved wrinkles: a soft shadow with a lit edge beside it. */
  wrinkles: { d: string; lit: string; width: number }[];
}

/** Paper grey for an amount of light: warm white in the light, neutral grey in the folds. */
function paperTone(light: number): string {
  const v = clamp01(light);
  const c = (dark: number, bright: number) => Math.round(dark + (bright - dark) * v).toString(16).padStart(2, '0');
  return `#${c(118, 255)}${c(120, 255)}${c(124, 252)}`;
}

/**
 * Close-up look of the crumpled ball, centred on 0, 0: every fold is shaded from its ridge into its valley, with curved
 * wrinkles on top. It is drawn once and fades in over the facets as they come to rest, in exactly the same places.
 */
export function buildBallDetail(m: CrumpleMesh, radius: number): BallDetail {
  const px = (i: number) => m.bx[i] * radius;
  const py = (i: number) => m.by[i] * radius;
  const at = (i: number) => `${px(i).toFixed(1)} ${py(i).toFixed(1)}`;
  const folds: BallFold[] = [];
  const wrinkles: BallDetail['wrinkles'] = [];
  m.shades.forEach((index, shade) => {
    for (let n = 0; n < index.length; n += 3) {
      const [a, b, c] = [index[n], index[n + 1], index[n + 2]];
      const seed = a * 31 + b * 7 + c;
      const cx = (px(a) + px(b) + px(c)) / 3;
      const cy = (py(a) + py(b) + py(c)) / 3;
      const mid = 1.04 - (shade / (CRUMPLE_SHADES - 1)) * 0.74;
      const swing = 0.12 + 0.26 * noise(seed);
      // Ridge at one corner, valley at the opposite side.
      const ridge = noise(seed + 3) < 0.5 ? a : c;
      folds.push({
        d: `M${at(a)}L${at(b)}L${at(c)}Z`,
        x1: px(ridge),
        y1: py(ridge),
        x2: 2 * cx - px(ridge) * 0.9,
        y2: 2 * cy - py(ridge) * 0.9,
        from: paperTone(mid + swing * 0.6),
        to: paperTone(mid - swing),
      });
      if (noise(seed + 9) < 0.3) {
        const bend = (noise(seed + 5) - 0.5) * radius * 0.34;
        const qx = (px(a) + px(c)) / 2 + bend;
        const qy = (py(a) + py(c)) / 2 - bend * 0.7;
        const curve = (o: number) =>
          `M${(px(a) + o).toFixed(1)} ${(py(a) + o).toFixed(1)}Q${(qx + o).toFixed(1)} ${(qy + o).toFixed(1)} ${(px(c) + o).toFixed(1)} ${(py(c) + o).toFixed(1)}`;
        wrinkles.push({ d: curve(0), lit: curve(-0.9), width: 0.7 + noise(seed + 6) * 0.9 });
      }
    }
  });
  // Around the rim, clockwise from the top left.
  const rim: number[] = [];
  const node = (r: number, column: number) => (column < COLS ? r * COLS + column : ROWS * COLS + r * COLS + column - COLS + 1);
  const last = 2 * COLS - 2;
  for (let c = 0; c <= last; c++) rim.push(node(0, c));
  for (let r = 1; r < ROWS; r++) rim.push(node(r, last));
  for (let c = last - 1; c >= 0; c--) rim.push(node(ROWS - 1, c));
  for (let r = ROWS - 2; r > 0; r--) rim.push(node(r, 0));
  return { outline: `M${rim.map(at).join('L')}Z`, folds, wrinkles };
}

/** The detailed ball replaces the moving facets while they settle. */
export function ballDetailOpacity(t: number): number {
  'worklet';
  return phase(t, [980, 1090]);
}
