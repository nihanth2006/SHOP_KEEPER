import test from 'node:test';
import assert from 'node:assert/strict';
import { LEAF_COUNT, LEAF_RING_RADIUS, LEAF_SIZES, legacyLeafSize, leafColours, leafOutlineWidth, leafPlacements, leafRotationMs, leafRotationSign, leafShowsVeins, pickLeafTone, resolveLeafSize } from './newLeafLoaderRules';

test('three sizes sit inside the specified ranges', () => {
  assert.ok(LEAF_SIZES.sm >= 28 && LEAF_SIZES.sm <= 36);
  assert.ok(LEAF_SIZES.md >= 48 && LEAF_SIZES.md <= 64);
  assert.ok(LEAF_SIZES.lg >= 80 && LEAF_SIZES.lg <= 100);
  assert.equal(resolveLeafSize('sm'), LEAF_SIZES.sm); assert.equal(resolveLeafSize('lg'), LEAF_SIZES.lg);
  assert.equal(resolveLeafSize(undefined), LEAF_SIZES.sm);
  assert.equal(resolveLeafSize(5), 16); assert.equal(resolveLeafSize(999), 140); assert.equal(resolveLeafSize(44.4), 44);
});
test('legacy spinner sizes map to leaf sizes', () => {
  assert.equal(legacyLeafSize('small'), LEAF_SIZES.sm); assert.equal(legacyLeafSize(undefined), LEAF_SIZES.sm);
  assert.equal(legacyLeafSize('large'), LEAF_SIZES.md); assert.equal(legacyLeafSize(22), 22);
});
test('one rotation takes 2 seconds at speed 1; speed scales the duration; bad speeds are safe', () => {
  assert.equal(leafRotationMs(undefined), 2000); assert.equal(leafRotationMs(1), 2000);
  assert.equal(leafRotationMs(2), 1000); assert.equal(leafRotationMs(0.5), 4000);
  for (const bad of [0, -1, NaN, Infinity] as number[]) assert.equal(leafRotationMs(bad), 2000);
  assert.equal(leafRotationMs(1000), 400);
});
test('direction: clockwise is positive rotation, counter-clockwise negative, default clockwise', () => {
  assert.equal(leafRotationSign('clockwise'), 1); assert.equal(leafRotationSign(undefined), 1); assert.equal(leafRotationSign('counterclockwise'), -1);
});
test('leaves are evenly spaced on one circle and keep fixed orientations', () => {
  const p = leafPlacements();
  assert.equal(p.length, LEAF_COUNT);
  for (const l of p) assert.ok(Math.abs(Math.hypot(l.x - 50, l.y - 50) - LEAF_RING_RADIUS) < 0.05 && true, 'on the circle'); assert.equal(LEAF_RING_RADIUS, 38);
  for (let i = 1; i < p.length; i++) assert.ok(Math.abs(p[i].angleDeg - p[i - 1].angleDeg - 360 / LEAF_COUNT) < 1e-9, 'even spacing');
  assert.equal(new Set(p.map((l) => `${l.x},${l.y}`)).size, LEAF_COUNT, 'no two leaves overlap');
  assert.deepEqual(p, leafPlacements(), 'placements are deterministic (rigid ring)');
  // leaf orientation follows the circle: consecutive leaves differ by exactly the angular step
  for (let i = 1; i < p.length; i++) assert.ok(Math.abs(p[i].rotationDeg - p[i - 1].rotationDeg - 360 / LEAF_COUNT) < 0.02);
  // the centre of the ring is empty: nothing is placed near it
  assert.ok(p.every((l) => Math.hypot(l.x - 50, l.y - 50) > 25));
});
test('outline stays about one pixel; veins only on larger loaders', () => {
  assert.ok(leafOutlineWidth(30) > leafOutlineWidth(88));
  for (const s of [30, 56, 88]) { const px = (leafOutlineWidth(s) * s) / 100 / 2; assert.ok(px >= 0.4 && px <= 3, `${s}px -> ${px}`); }
  assert.equal(leafShowsVeins(30), false); assert.equal(leafShowsVeins(56), true);
});
test('colours: both modes, every tone, outline is the darkest, dark-mode leaves are bright', () => {
  for (const mode of ['light', 'dark'] as const) for (const tone of ['default', 'light', 'dark'] as const) {
    const c = leafColours(mode, tone);
    for (const v of Object.values(c)) assert.match(v, /^#[0-9A-F]{6}$/i);
  }
  const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * 0.2126 + ((n >> 8) & 255) * 0.7152 + (n & 255) * 0.0722) / 255; };
  assert.ok(lum(leafColours('dark').fill) > 0.55, 'bright green on dark surfaces');
  assert.ok(lum(leafColours('dark').outline) < 0.15 && lum(leafColours('light').outline) < 0.15);
  assert.ok(lum(leafColours('dark').vein) > lum(leafColours('dark').fill), 'dark mode details are lighter than the leaf');
  assert.notEqual(leafColours('light').fill, leafColours('dark').fill);
});
test('tone: accent surface -> dark leaves, white legacy spinner -> pale leaves, otherwise page tone', () => {
  assert.equal(pickLeafTone({ onAccent: true, legacyColor: '#FFFFFF' }), 'dark');
  assert.equal(pickLeafTone({ legacyColor: '#FFFFFF' }), 'light'); assert.equal(pickLeafTone({ legacyColor: '#F1FBEA' }), 'light'); assert.equal(pickLeafTone({ legacyColor: '#FFF' }), 'light');
  assert.equal(pickLeafTone({ legacyColor: '#173B22' }), 'default'); assert.equal(pickLeafTone({ legacyColor: '#148A3A' }), 'default');
  assert.equal(pickLeafTone({}), 'default'); assert.equal(pickLeafTone({ legacyColor: 'rgba(0,0,0,1)' }), 'default');
});
