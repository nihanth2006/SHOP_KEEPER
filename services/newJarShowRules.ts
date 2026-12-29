/** Timing and geometry of the Explore jar show (components/explore/PickleJarSelectionAnimation.tsx). Pure and unit tested. */
import type { IngredientKey, IngredientKind, IngredientPiece } from './newJarIngredients';

export interface Rect { x: number; y: number; w: number; h: number }

/** Durations in ms. */
export const JAR_SHOW = {
  select: 150,
  /** The first part of `select`: the lifted jar loads its pictures before it takes over. */
  prepare: 85,
  emerge: 560,
  burst: 540,
  hold: 1400,
  fade: 380,
  back: 540,
  /** Afterwards the chosen jar stays in the centre this long before the carousel turns again. */
  rest: 3000,
  /** If frames stop arriving (a hidden browser tab), the show is ended after this. */
  safety: 7000,
} as const;
export type JarShowPhase = 'select' | 'emerge' | 'burst' | 'hold' | 'fade' | 'back';

/** The front label and the stock ribbon inside the 136 x 208 jar: nothing may cover them. */
export const JAR_LABEL: Rect = { x: 12, y: 86, w: 112, h: 118 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const GAP = 8;
const EDGE = 10;
/** The thin hook above the lid. Where room is short only the hook may reach over an edge, never the jar. */
const HOOK = 20;

export interface HeroPlace {
  side: 'below' | 'above';
  scale: number;
  /** Centre of the jar in its hero position. */
  cx: number;
  cy: number;
  jar: Rect;
  /** The visible page under the header. */
  view: Rect;
  /** Where ingredients may come to rest: the visible screen outside the red box, on the jar's side. */
  area: Rect;
}

/**
 * Finds the spot outside the red box. `view` is the visible page under the header; the roomier side wins. The jar comes
 * forward, so it is always larger than it hung (`fromScale`), and larger still where the screen has room for it.
 */
export function heroPlace(box: Rect, view: Rect, jarW: number, jarH: number, fromScale = 0.95): HeroPlace {
  const viewEnd = view.y + view.h;
  const boxEnd = box.y + box.h;
  const minScale = Math.max(1, fromScale * 1.04);
  const maxScale = Math.max(minScale, clamp((view.w * 0.46) / jarW, 1.12, 1.42));
  const options = (['below', 'above'] as const).map((side) => {
    const room = Math.max(0, side === 'below' ? viewEnd - EDGE - boxEnd - GAP : box.y - GAP - view.y - 4);
    const fits = room / jarH;
    const scale = clamp(fits >= 1.18 ? fits : Math.min(1.18, (room + HOOK) / jarH), minScale, maxScale);
    return { side, room, scale, over: Math.max(0, jarH * scale - room - HOOK) };
  });
  const [below, above] = options;
  const best = above.over < below.over - 1 || (Math.abs(above.over - below.over) <= 1 && above.scale > below.scale + 0.02) ? above : below;
  const h = jarH * best.scale;
  const w = jarW * best.scale;
  const spare = clamp((best.room - h) / 2, 0, 18);
  const top = best.side === 'below'
    ? Math.min(boxEnd + GAP + spare, viewEnd - EDGE - h)
    : Math.max(box.y - GAP - spare - h, view.y + 4 - HOOK);
  const cx = view.x + view.w / 2;
  const area = best.side === 'below'
    ? { x: view.x + 4, y: Math.max(view.y, boxEnd + 3), w: view.w - 8, h: 0 }
    : { x: view.x + 4, y: view.y + 2, w: view.w - 8, h: Math.max(0, box.y - 3 - view.y - 2) };
  if (best.side === 'below') area.h = Math.max(0, viewEnd - 4 - area.y);
  return { side: best.side, scale: best.scale, cx, cy: top + h / 2, jar: { x: cx - w / 2, y: top, w, h }, view, area };
}

function random(seed: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Particle {
  id: number;
  key: IngredientKey;
  kind: IngredientKind;
  /** Resting centre. */
  x: number;
  y: number;
  size: number;
  /** In front of the jar's edge, or behind the jar. */
  front: boolean;
  /** 0-0.25 of the burst. */
  delay: number;
  spin: number;
  turn: number;
  arc: number;
  sway: number;
}

const SIZE: Record<IngredientKind, number> = { main: 52, leaf: 48, spice: 33 };
/** The app's floating menu button (56 px, bottom right) stays above everything, so no piece rests under it. */
const MENU = 78;
/** Whole fruit and thin pods read better a little larger, single cloves smaller. */
const FACTOR: Partial<Record<IngredientKey, number>> = {
  curryleaf: 1.15, gongura: 1.12, redchilli: 1.12, greenchilli: 1.12, drychilli: 1.12, stuffedchilli: 1.15, curdchilli: 1.1, garlicclove: 0.86,
  tamarind: 0.95, chillipowder: 1.25, turmericpowder: 1.25, masala: 1.25, jaggery: 0.86, peas: 0.8, peanut: 0.8, lemonslice: 0.92, turmeric: 0.95,
};
export const MAX_PARTICLES = 20;

const hit = (x: number, y: number, r: number, b: Rect) =>
  x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h;

/** Spreads the pieces around the jar: inside `area` (never over the red box), clear of the label, evenly on both sides. */
export function planParticles(seed: string, pieces: readonly IngredientPiece[], hero: HeroPlace): Particle[] {
  const menu: Rect = { x: hero.area.x + hero.area.w - MENU + 4, y: hero.view.y + hero.view.h - MENU, w: MENU, h: MENU };
  const rnd = random(seed);
  const { area, jar, scale } = hero;
  const sides = Math.max(40, (area.w - jar.w) / 2);
  const unit = clamp(Math.sqrt((sides * 2 * Math.max(120, area.h)) / 56000), 0.62, 1.12);
  const label: Rect = { x: jar.x + JAR_LABEL.x * scale - 3, y: jar.y + JAR_LABEL.y * scale - 3, w: JAR_LABEL.w * scale + 6, h: JAR_LABEL.h * scale + 6 };
  // One of each first, so a crowded recipe still shows every ingredient.
  const queue: IngredientPiece[] = [];
  for (let round = 0; queue.length < MAX_PARTICLES && round < 9; round++) for (const p of pieces) if (round < p.count && queue.length < MAX_PARTICLES) queue.push(p);
  const order: Record<IngredientKind, number> = { main: 0, leaf: 1, spice: 2 };
  queue.sort((a, b) => order[a.kind] - order[b.kind]);

  const out: Particle[] = [];
  let fronts = 0;
  queue.forEach((p, id) => {
    const size = Math.round(SIZE[p.kind] * (FACTOR[p.key] ?? 1) * unit * (0.88 + rnd() * 0.26));
    const r = size / 2;
    let best: { x: number; y: number; score: number; touches: boolean } | null = null;
    for (let i = 0; i < 60; i++) {
      const left = (id + i) % 2 === 0;
      const x = left ? area.x + r + rnd() * Math.max(1, jar.x - area.x - r + r * 0.5) : area.x + area.w - r - rnd() * Math.max(1, area.x + area.w - jar.x - jar.w - r + r * 0.5);
      const y = area.y + r + rnd() * Math.max(1, area.h - size);
      if (hit(x, y, r * 0.86, label) || hit(x, y, r * 0.8, menu)) continue;
      const near = out.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.y - y) - (q.size + size) * 0.43), 90);
      const touches = hit(x, y, r * 0.7, jar);
      const score = near - (touches ? 5 : 0) + rnd() * 3 + (i % 2 ? -4 : 0);
      if (!best || score > best.score) best = { x, y, score, touches };
    }
    if (!best) return;
    const front = best.touches && p.kind !== 'main' && fronts < 3;
    if (front) fronts++;
    const away = best.x < jar.x + jar.w / 2 ? -1 : 1;
    out.push({
      id, key: p.key, kind: p.kind, x: best.x, y: best.y, size, front,
      delay: rnd() * 0.22,
      spin: away * (120 + rnd() * 160),
      turn: (rnd() - 0.5) * (p.kind === 'spice' ? 180 : 64),
      arc: 14 + rnd() * 34,
      sway: rnd() * Math.PI * 2,
    });
  });
  return out;
}
