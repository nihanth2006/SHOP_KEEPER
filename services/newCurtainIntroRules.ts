// MA INTI PACHALLU - launch curtain intro (pure maths: no React Native, so it runs under Node tests).
// One clock in milliseconds drives every layer. Functions marked 'worklet' run on the UI thread and must be defined
// before the worklets that call them.

/** Strict total, counted from the first moment the curtain is on screen. */
export const INTRO_TOTAL_MS = 4500;

/** The layer is removed here: after the last fade, with room for a late timer on a busy phone. */
export const INTRO_REMOVE_MS = 4440;

export const INTRO_TIMES = {
  shimmer: [60, 900],
  /** The two curtains have their own timing. */
  openLeft: [600, 1640],
  openRight: [650, 1700],
  /** The gathered fabric slips behind the golden frame. */
  gatherOut: [1720, 2240],
  frameTop: [1700, 2160],
  frameBottom: [1750, 2220],
  frameCentre: [2090, 2400],
  frameSweep: [2140, 2640],
  frameGlint: [2020, 2760],
  logo: [2500, 3700],
  logoGlint: [3020, 3560],
  mascot: [3300, 3900],
  taglineOne: [3330, 3700],
  taglineTwo: [3440, 3820],
  exit: [4020, 4430],
} as const;

/** The waiting time for the fabric pictures belongs to scene 1 (closed curtain); it never makes the intro longer. */
export const CURTAIN_LOAD_LIMIT_MS = 350;

/** The intro belongs to an app launch at the front door: never on a web link into a page, a sign-in callback or a reset link. */
export function shouldPlayLaunchIntro(input: { web: boolean; pathname?: string; search?: string; hash?: string }): boolean {
  if (!input.web) return true;
  const path = (input.pathname ?? '/').replace(/\/(index\.html)?$/, '');
  if (path !== '') return false;
  return !/(^|[?#&])(autostart|code|token_hash|access_token|type|error|error_code|invited)=/.test(`${input.search ?? ''}&${(input.hash ?? '').replace(/^#/, '')}`);
}

export function clamp01(v: number): number {
  'worklet';
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function span(t: number, range: readonly [number, number]): number {
  'worklet';
  return clamp01((t - range[0]) / (range[1] - range[0]));
}

export function easeOut(u: number): number {
  'worklet';
  return 1 - Math.pow(1 - u, 3);
}

export function easeInOut(u: number): number {
  'worklet';
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/** 0 to 1 with one small overshoot, settled at u = 1. */
export function softSpring(u: number): number {
  'worklet';
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return 1 - Math.exp(-5.2 * u) * Math.cos(6.4 * u) * (1 - u * u * u);
}

// ---- curtain ------------------------------------------------------------------------------------------------------

/** -1 left curtain, 1 right curtain. */
export type CurtainSide = -1 | 1;

/** Width of a gathered fold compared with an open one. */
const GATHER = 0.2;

export function foldCount(panelWidth: number): number {
  return Math.max(5, Math.min(9, Math.round(panelWidth / 40)));
}

/**
 * Distance of a fold's centre from the outer edge of the screen (fold 0 is the outermost). The pull starts at the
 * leading edge: each fold stays where it hangs until the gathered fabric reaches it, then it is pushed along.
 */
export function foldDistance(i: number, n: number, side: CurtainSide, t: number, panelWidth: number): number {
  'worklet';
  const pitch = panelWidth / n;
  const u = span(t, side < 0 ? INTRO_TIMES.openLeft : INTRO_TIMES.openRight);
  const pull = u * u * (3 - 2 * u) * 0.55 + (1 - Math.pow(1 - u, 2)) * 0.45;
  const slack = 0.35 * pitch;
  const lead = panelWidth + slack + (n * GATHER * pitch - panelWidth - slack) * pull;
  const hanging = (i + 0.5) * pitch;
  const pushed = lead - (n - 1 - i + 0.5) * GATHER * pitch;
  const k = 0.3 * pitch;
  // Smooth minimum: the fold is picked up softly.
  const low = Math.min(hanging, pushed);
  const soft = low - k * Math.log(1 + Math.exp(-Math.abs(hanging - pushed) / k)) * (u > 0 ? Math.min(1, u * 6) * (1 - u) : 0);
  const out = easeInOut(span(t, INTRO_TIMES.gatherOut)) * (n * GATHER + 1.4) * pitch;
  const breathing = (1 - u) * 0.7 * Math.sin(t / 330 + i * 0.9 + side) * (i / n);
  return soft + breathing - out;
}

/** One fold: position, squeeze and how far its hem trails behind (radians, positive = towards the centre of the stage). */
export function foldState(i: number, n: number, side: CurtainSide, t: number, panelWidth: number, height: number) {
  'worklet';
  const pitch = panelWidth / n;
  const d = foldDistance(i, n, side, t, panelWidth);
  const gap = i === 0 ? 2 * Math.max(0, d + easeInOut(span(t, INTRO_TIMES.gatherOut)) * (n * GATHER + 1.4) * pitch) : d - foldDistance(i - 1, n, side, t, panelWidth);
  const open = clamp01((gap / pitch - GATHER) / (1 - GATHER));
  // The hem follows the rail with a delay, so it lags while moving and swings through when the rail stops.
  const speed = (a: number) => (foldDistance(i, n, side, a + 12, panelWidth) - foldDistance(i, n, side, a - 12, panelWidth)) / 24;
  const lag = -(speed(t - 50) * 95 + speed(t - 150) * 60) + (speed(t - 230) - speed(t - 330)) * 60;
  return { distance: d, squeeze: 0.4 + 0.6 * open, lean: Math.atan2(lag, height) };
}

// ---- golden frame -------------------------------------------------------------------------------------------------

/** Units of the supplied frame picture: 352 wide. The straight parts stretch, the ornaments keep their shape. */
export function frameUnit(w: number, h: number): number {
  return Math.min(w / 352, h / 620);
}

type Pt = [number, number];
type Curve = [Pt, Pt, Pt, Pt];

/** Left half of the opening, from the top cusp to the bottom cusp, traced from the supplied frame. */
function halfOpening(w: number, h: number): Curve[] {
  const k = frameUnit(w, h);
  const cx = w / 2;
  const l = (x: number, y: number): Pt => [x * k, y * k];
  const c = (x: number, y: number): Pt => [cx - x * k, y * k];
  const line = (a: Pt, b: Pt): Curve => [a, [a[0] + (b[0] - a[0]) / 3, a[1] + (b[1] - a[1]) / 3], [a[0] + ((b[0] - a[0]) * 2) / 3, a[1] + ((b[1] - a[1]) * 2) / 3], b];
  const top: Curve[] = [
    [c(0, 10), c(8, 22), c(26, 31), c(58, 31)],
    line(c(58, 31), l(96, 31)),
    [l(96, 31), l(78, 31), l(62, 40), l(57.5, 54)],
    [l(57.5, 54), l(36, 53.5), l(18, 70), l(18, 94)],
  ];
  const flip = (p: Pt): Pt => [p[0], h - p[1]];
  const bottom = [...top].reverse().map(([a, b, d, e]): Curve => [flip(e), flip(d), flip(b), flip(a)]);
  return [...top, line(l(18, 94), flip(l(18, 94))), ...bottom];
}

const n1 = (v: number) => v.toFixed(1);

export function frameOpeningPath(w: number, h: number): string {
  const left = halfOpening(w, h);
  const m = (p: Pt) => `${n1(p[0])} ${n1(p[1])}`;
  const x = (p: Pt): Pt => [w - p[0], p[1]];
  const down = left.map(([, b, c, d]) => `C${m(b)} ${m(c)} ${m(d)}`).join('');
  const up = [...left].reverse().map(([a, b, c]) => `C${m(x(c))} ${m(x(b))} ${m(x(a))}`).join('');
  return `M${m(left[0][0])}${down}${up}Z`;
}

/** Evenly spaced points along the left half of the opening, for the light that travels along the border. */
export function frameTrack(w: number, h: number, count = 40): { at: number[]; x: number[]; y: number[] } {
  const pts: Pt[] = [];
  for (const [a, b, c, d] of halfOpening(w, h)) {
    for (let i = pts.length ? 1 : 0; i <= 24; i++) {
      const u = i / 24;
      const v = 1 - u;
      const f = (k: 0 | 1) => v * v * v * a[k] + 3 * v * v * u * b[k] + 3 * v * u * u * c[k] + u * u * u * d[k];
      pts.push([f(0), f(1)]);
    }
  }
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[len.length - 1];
  const out = { at: [] as number[], x: [] as number[], y: [] as number[] };
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = (i / (count - 1)) * total;
    while (j < len.length - 2 && len[j + 1] < s) j++;
    const f = (s - len[j]) / Math.max(1e-6, len[j + 1] - len[j]);
    out.at.push(i / (count - 1));
    out.x.push(pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f);
    out.y.push(pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f);
  }
  return out;
}

/** Leaf spray of the top-left corner, traced from the supplied frame (same units as frameUnit). */
export const FRAME_LEAVES = [
  'M31.5 15.7C40.7 18.7 49 13.7 54.8 9.5C59.8 7 64 7.3 68.2 8.3C60.7 9.5 57.3 13.7 54 17C48.2 21.7 39 20.3 31.5 15.7Z',
  'M21.5 7.8C25 5 32 2.8 36.8 3.3C35.5 8 29 11.5 21.5 7.8Z',
  'M29.8 13.3C35 12 42 10.5 47.8 8.3C47.5 13.5 38 17.3 29.8 13.3Z',
  'M23.7 14.5C31.5 17.8 35.7 22 35.7 28.7C28 27.5 24.5 21 23.7 14.5Z',
  'M14 11.2C8.5 17 6.8 24 7 31.2C15.7 27.8 17.5 18.7 14 11.2Z',
  'M20.7 13.7C18 26 23.5 35 23.2 45C27.8 34.5 26 23.7 20.7 13.7Z',
  'M20.7 31.2C13.5 34 10.5 39 11.5 41.2C18 42 22.3 38 20.7 31.2Z',
  'M21.5 39.5C16 47.5 6.5 50 8.7 60.3C9.5 53.7 18 50.3 21.5 39.5Z',
];
export const FRAME_STEM = 'M8 1C12 4 14 7.5 17 9C22 12 27 14.5 33 16.6M14.5 7.5C20 14 22 26 21.5 40';

// ---- composition --------------------------------------------------------------------------------------------------

export const LOGO_ASPECT = 2000 / 667;
export const MASCOT_ASPECT = 620 / 405;

/** Logo in the centre, the mascot looking over it, the tagline below: always inside the opening of the frame. */
export function introLayout(w: number, h: number) {
  const unit = Math.min(w * 0.82, h * 0.5, 620);
  const logo = { width: unit, height: unit / LOGO_ASPECT };
  const mascot = { width: unit * 0.56, height: (unit * 0.56) / MASCOT_ASPECT };
  const text = unit * 0.078;
  const tucked = mascot.height * 0.09; // part of the pot that stays behind the logo
  const tagline = text * 3.6;
  const top = h / 2 - (mascot.height - tucked + logo.height + text + tagline) / 2;
  const logoTop = top + mascot.height - tucked;
  return {
    logo: { ...logo, left: (w - logo.width) / 2, top: logoTop },
    mascot: { ...mascot, left: (w - mascot.width) / 2, top },
    tagline: { fontSize: text, top: logoTop + logo.height + text, height: tagline },
  };
}

export interface IntroParticle {
  x: number;
  y: number;
  size: number;
  start: number;
  life: number;
  drift: number;
}

/** Floating gold dust: fixed positions (fractions of the screen), few enough for modest phones. */
export function introParticles(): IntroParticle[] {
  const r = (n: number) => {
    const s = Math.sin(n * 91.7 + 13.3) * 43758.5453;
    return s - Math.floor(s);
  };
  return Array.from({ length: 16 }, (_, i) => {
    const start = 900 + r(i) * 2300;
    return {
      x: 0.12 + 0.76 * ((i * 0.618 + r(i + 40) * 0.12) % 1),
      y: 0.24 + 0.62 * r(i + 80),
      size: 7 + 11 * r(i + 120),
      start,
      life: Math.min(1100 + r(i + 160) * 700, INTRO_TIMES.exit[1] - start),
      drift: (r(i + 200) - 0.5) * 0.08,
    };
  });
}

/** Where the clock starts after waiting for the fabric pictures: the wait has already used part of scene 1. */
export function clockAfterWaiting(waitedMs: number): number {
  return Math.max(0, Math.min(INTRO_TOTAL_MS, waitedMs));
}

/** The app is a phone app: on a wide window it stays in a centred column of this width, and so does the launch intro. */
export const APP_COLUMN_WIDTH = 460;
export const introStageWidth = (windowWidth: number) => Math.min(windowWidth, APP_COLUMN_WIDTH);
