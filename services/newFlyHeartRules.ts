/** Numbers and geometry for the flying wishlist heart (components/motion/newFlyHeart.tsx). */
export interface Box { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }

export const FLY_HEART = {
  size: 28,
  /** Final size inside the 23 px header icon: about 15 px. */
  landScale: 0.54,
  flyMs: 620,
  restMs: 120,
  burstMs: 450,
  safetyMs: 4000,
} as const;

/** Control point of the curve: bowed away from the straight line and lifted, so the heart arcs into the icon. */
export function bezierControl(start: Point, end: Point): Point {
  const rise = Math.max(40, Math.min(140, Math.abs(start.y - end.y) * 0.35));
  const side = end.x >= start.x ? -1 : 1;
  return { x: (start.x + end.x) / 2 + side * 50, y: Math.max(12, Math.min(start.y, end.y) + (Math.abs(start.y - end.y) * 0.25) - rise) };
}

/** Ten hearts thrown in different directions, with different sizes and turns. */
export const BURST_PARTICLES = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2 + 0.3;
  const reach = [34, 26, 40, 30, 37][i % 5];
  return {
    dx: Math.round(Math.cos(angle) * reach),
    dy: Math.round(Math.sin(angle) * reach),
    size: [11, 8, 13, 9, 10][i % 5],
    turn: (i % 2 ? 1 : -1) * (30 + (i % 3) * 25),
    light: i % 3 === 1,
  };
});
