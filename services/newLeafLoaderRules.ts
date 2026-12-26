// Pure rules for the MA INTI PACHALLU leaf-ring loading indicator (no React / no native imports so they are unit-tested).
export type LeafLoaderMode = 'light' | 'dark';
/** default = page surface of the active mode; light = pale leaves for green/dark solid backgrounds; dark = deep leaves for bright accent backgrounds. */
export type LeafTone = 'default' | 'light' | 'dark';
export type LeafSizeName = 'sm' | 'md' | 'lg';
export type LeafDirection = 'clockwise' | 'counterclockwise';

/** Spec: small 28-36 px (buttons), medium 48-64 px (page loading), large 80-100 px (initial / major operations). */
export const LEAF_SIZES: Record<LeafSizeName, number> = { sm: 30, md: 56, lg: 88 };
export const LEAF_COUNT = 8;
/** Ring radius and leaf scale in the 100x100 drawing space. Leaves are ~23 units long on a 38-unit ring: clearly separate leaves with even gaps. */
export const LEAF_RING_RADIUS = 38;
export const LEAF_SCALE = 1.2;
/** One full turn in 2 seconds at speed 1. */
export const LEAF_ROTATION_MS = 2000;
export const LEAF_MIN_PX = 16;
export const LEAF_MAX_PX = 140;

export function resolveLeafSize(size: LeafSizeName | number | undefined): number {
  if (typeof size === 'number' && Number.isFinite(size)) return Math.min(LEAF_MAX_PX, Math.max(LEAF_MIN_PX, Math.round(size)));
  return LEAF_SIZES[(size as LeafSizeName) in LEAF_SIZES ? (size as LeafSizeName) : 'sm'];
}

/** Maps the size vocabulary of React Native's ActivityIndicator ('small' | 'large' | number) to the leaf sizes. */
export function legacyLeafSize(size: 'small' | 'large' | number | undefined): number {
  if (size === 'large') return LEAF_SIZES.md;
  if (typeof size === 'number') return resolveLeafSize(size);
  return LEAF_SIZES.sm;
}

/** Duration of one full rotation. speed 1 = 2 s, 2 = 1 s, 0.5 = 4 s. Invalid speeds fall back to 1. */
export function leafRotationMs(speed: number | undefined): number {
  const s = typeof speed === 'number' && Number.isFinite(speed) && speed > 0 ? speed : 1;
  return Math.round(Math.min(20000, Math.max(400, LEAF_ROTATION_MS / s)));
}

/** +1 turns clockwise on screen (positive CSS / React Native rotation), -1 counter-clockwise. */
export function leafRotationSign(direction: LeafDirection | undefined): 1 | -1 {
  return direction === 'counterclockwise' ? -1 : 1;
}

export interface LeafPlacement { index: number; angleDeg: number; x: number; y: number; rotationDeg: number }

/**
 * Leaves sit evenly on an invisible circle (viewBox 0..100, centre 50,50). Each leaf points along the circle
 * (clockwise tangent) with a small outward lean, so the ring reads as leaves chasing each other.
 * The placements are fixed: the whole ring rotates as one rigid unit, leaves never move relative to each other.
 */
export function leafPlacements(count = LEAF_COUNT, radius = LEAF_RING_RADIUS, centre = 50, leanDeg = -12): LeafPlacement[] {
  const out: LeafPlacement[] = [];
  for (let i = 0; i < count; i++) {
    const angleDeg = (360 / count) * i;
    const rad = (angleDeg * Math.PI) / 180;
    out.push({
      index: i,
      angleDeg,
      x: round2(centre + radius * Math.cos(rad)),
      y: round2(centre + radius * Math.sin(rad)),
      rotationDeg: round2(angleDeg + 90 + leanDeg),
    });
  }
  return out;
}
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Outline thickness in viewBox units: the outline is drawn BEHIND the leaf, so about half of this shows as a thin edge (~1 px) at every size. */
export function leafOutlineWidth(sizePx: number): number {
  return round2(Math.min(5, Math.max(1.8, (2.2 * 100) / Math.max(1, sizePx))));
}
/** Side veins are only drawn when there is room for them (they turn to mush on a 30 px loader). */
export const leafShowsVeins = (sizePx: number): boolean => sizePx >= 44;

export interface LeafColours { fill: string; shade: string; vein: string; outline: string }
const COLOURS: Record<LeafLoaderMode, Record<LeafTone, LeafColours>> = {
  light: {
    default: { fill: '#6CC24A', shade: '#3E9B34', vein: '#1E6B2A', outline: '#0C2A14' },
    light: { fill: '#F4FCE6', shade: '#C4E79A', vein: '#2F7A2B', outline: '#0E3B1B' },
    dark: { fill: '#14833A', shade: '#0B5A26', vein: '#9DE8B1', outline: '#052B12' },
  },
  dark: {
    default: { fill: '#4ADE80', shade: '#2DB866', vein: '#B7F5CC', outline: '#0B2415' },
    light: { fill: '#D9FBE4', shade: '#8FE6AE', vein: '#1B7A3E', outline: '#0B2415' },
    dark: { fill: '#0F5A28', shade: '#083A19', vein: '#7FE39A', outline: '#04200C' },
  },
};
export function leafColours(mode: LeafLoaderMode, tone: LeafTone = 'default'): LeafColours {
  return COLOURS[mode === 'dark' ? 'dark' : 'light'][tone] ?? COLOURS.light.default;
}

function lum(hex: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/**
 * Chooses the leaf tone for a loader that replaced a legacy spinner. A bright accent button in dark mode needs deep leaves;
 * a spinner that was white / near-white (sitting on a solid green button) needs pale leaves; everything else uses the page tone.
 */
export function pickLeafTone(opts: { legacyColor?: unknown; onAccent?: boolean }): LeafTone {
  if (opts.onAccent) return 'dark';
  if (typeof opts.legacyColor === 'string') {
    const l = lum(opts.legacyColor);
    if (l !== null && l > 0.8) return 'light';
  }
  return 'default';
}
