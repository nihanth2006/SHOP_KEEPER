import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { EXACT_56_PICKLE_NAMES } from './exploreCarouselEngine';
import { getJarIngredients, INGREDIENT_KEYS, JAR_INGREDIENTS } from './newJarIngredients';
import { heroPlace, JAR_LABEL, JAR_SHOW, MAX_PARTICLES, planParticles, type Rect } from './newJarShowRules';

const root = join(import.meta.dir, '..');
const art = join(root, 'assets/newbrand/ingredients');
const key = (n: string) => n.trim().toLowerCase();
const of = (n: string) => getJarIngredients({ name: n });
const has = (n: string, ...keys: string[]) => keys.forEach((k) => expect(of(n).map((p) => p.key as string)).toContain(k));

const SCREENS: Array<{ name: string; box: Rect; view: Rect }> = [
  { name: '390x844', box: { x: 16, y: 274, w: 358, h: 294 }, view: { x: 0, y: 80, w: 390, h: 764 } },
  { name: '320x640', box: { x: 16, y: 274, w: 288, h: 294 }, view: { x: 0, y: 80, w: 320, h: 560 } },
  { name: '375x667', box: { x: 16, y: 274, w: 343, h: 294 }, view: { x: 0, y: 80, w: 375, h: 587 } },
  { name: '430x932', box: { x: 16, y: 274, w: 398, h: 294 }, view: { x: 0, y: 80, w: 430, h: 852 } },
  { name: '390x844 searching', box: { x: 16, y: 309, w: 358, h: 294 }, view: { x: 0, y: 80, w: 390, h: 764 } },
  { name: '390x844 scrolled', box: { x: 16, y: 84, w: 358, h: 294 }, view: { x: 0, y: 80, w: 390, h: 764 } },
];

describe('ingredients of the 56 pickles', () => {
  test('every catalogue product has its own line and there are no others', () => {
    expect(EXACT_56_PICKLE_NAMES.length).toBe(56);
    expect([...JAR_INGREDIENTS.keys()].sort()).toEqual(EXACT_56_PICKLE_NAMES.map(key).sort());
  });
  test('every line is valid: known pictures, whole counts, main pieces, a leaf and a spice, nothing twice', () => {
    for (const [name, pieces] of JAR_INGREDIENTS) {
      for (const p of pieces) {
        expect(INGREDIENT_KEYS as readonly string[], `${name}: ${p.key}`).toContain(p.key);
        expect(Number.isInteger(p.count) && p.count > 0, `${name}: ${p.key}`).toBe(true);
      }
      expect(new Set(pieces.map((p) => p.key)).size, name).toBe(pieces.length);
      for (const kind of ['main', 'leaf', 'spice']) expect(pieces.some((p) => p.kind === kind), `${name}: ${kind}`).toBe(true);
      const total = pieces.reduce((n, p) => n + p.count, 0);
      expect(total >= 10 && total <= MAX_PARTICLES, `${name}: ${total}`).toBe(true);
    }
  });
  test('no two products share the same mix', () => {
    expect(new Set([...JAR_INGREDIENTS.values()].map((p) => JSON.stringify(p))).size).toBe(56);
  });
  test('the named examples show what they are made of', () => {
    has('Garlic Pickle', 'garlicclove', 'curryleaf', 'mustard');
    has('Andhra Avakaya', 'rawmango', 'mustard', 'curryleaf');
    has('Gongura Pickle', 'gongura', 'redchilli');
    has('Classic Lemon Pickle', 'lemonslice', 'lemon', 'greenleaf');
    has('Red Chilli Pickle', 'redchilli');
    has('Green Chilli Pickle', 'greenchilli', 'redchilli');
    has('Chicken Pickle', 'chickenpiece', 'curryleaf');
    has('Boneless Chicken Pickle', 'boneless');
    has('Prawn Pickle', 'prawn', 'curryleaf');
    has('Fish Pickle', 'fish', 'curryleaf');
    has('Mixed Vegetable Pickle', 'carrot', 'cauliflower', 'turnip', 'curryleaf');
    has('Drumstick Pickle', 'drumstick');
  });
  test('meat and fish appear only in the products made from them', () => {
    const meat: Record<string, RegExp> = { chicken: /chicken/i, chickenpiece: /chicken/i, boneless: /boneless/i, mutton: /mutton/i, prawn: /prawn/i, fish: /fish/i };
    for (const [name, pieces] of JAR_INGREDIENTS) for (const p of pieces) if (meat[p.key]) expect(meat[p.key].test(name), `${name}: ${p.key}`).toBe(true);
    expect(of('Boneless Chicken Pickle').some((p) => p.key === 'chicken' || p.key === 'chickenpiece')).toBe(false);
  });
  test('a product added later is read from its own ingredient list', () => {
    const keys = getJarIngredients({ name: 'Pumpkin Pickle', ingredients: 'Pumpkin, Garlic, Tamarind, Cumin' }).map((p) => p.key as string);
    expect(keys).toContain('garlicclove');
    expect(keys).toContain('tamarind');
    expect(keys).toContain('cumin');
    expect(getJarIngredients({ name: 'Mystery' }).length).toBeGreaterThan(0);
  });
  test('every picture exists, is listed, and is small', () => {
    const list = readFileSync(join(root, 'components/explore/newIngredientImages.ts'), 'utf8');
    for (const k of INGREDIENT_KEYS) {
      expect(existsSync(join(art, `${k}.webp`)), k).toBe(true);
      expect(list.includes(`  ${k}: require(`), k).toBe(true);
      expect(statSync(join(art, `${k}.webp`)).size, k).toBeLessThan(12_000);
    }
    const extra = readdirSync(art).filter((f) => !f.startsWith('effect') && !(INGREDIENT_KEYS as readonly string[]).includes(f.replace('.webp', '')));
    expect(extra).toEqual([]);
  });
});

describe('where the jar and its ingredients go', () => {
  for (const s of SCREENS) {
    test(`${s.name}: the jar stands outside the red box and on the page`, () => {
      for (const from of [0.6, 0.95, 1.12]) {
        const h = heroPlace(s.box, s.view, 136, 208, from);
        // Everything below the hook: lid, glass and label.
        const top = h.jar.y + 24 * h.scale;
        const overlap = Math.max(0, Math.min(h.jar.y + h.jar.h, s.box.y + s.box.h) - Math.max(top, s.box.y));
        expect(overlap / h.jar.h).toBeLessThan(from > 1 && s.view.h < 700 ? 0.2 : 0.03);
        if (s.view.h > 700) expect(overlap).toBe(0);
        expect(top).toBeGreaterThanOrEqual(s.view.y);
        expect(h.jar.y + h.jar.h).toBeLessThanOrEqual(s.view.y + s.view.h);
        expect(h.scale).toBeGreaterThan(from);
      }
    });
    test(`${s.name}: all 56 bursts stay outside the red box, on screen and off the label`, () => {
      const h = heroPlace(s.box, s.view, 136, 208);
      const label = { x: h.jar.x + JAR_LABEL.x * h.scale, y: h.jar.y + JAR_LABEL.y * h.scale, w: JAR_LABEL.w * h.scale, h: JAR_LABEL.h * h.scale };
      for (const [name, pieces] of JAR_INGREDIENTS) {
        const plan = planParticles(name, pieces, h);
        expect(plan.length, name).toBeGreaterThanOrEqual(10);
        for (const k of pieces) expect(plan.some((p) => p.key === k.key), `${name} shows ${k.key}`).toBe(true);
        for (const p of plan) {
          const r = p.size / 2;
          const inBox = p.x + r > s.box.x && p.x - r < s.box.x + s.box.w && p.y + r > s.box.y && p.y - r < s.box.y + s.box.h;
          expect(inBox, `${name} ${p.key} over the red box`).toBe(false);
          expect(p.x - r >= s.view.x - 1 && p.x + r <= s.view.x + s.view.w + 1 && p.y - r >= s.view.y - 1 && p.y + r <= s.view.y + s.view.h + 1, `${name} ${p.key} on screen`).toBe(true);
          expect(p.x > s.view.x + s.view.w - 74 && p.y > s.view.y + s.view.h - 74, `${name} ${p.key} under the menu button`).toBe(false);
          expect(p.x > label.x && p.x < label.x + label.w && p.y > label.y && p.y < label.y + label.h, `${name} ${p.key} on the label`).toBe(false);
        }
        const left = plan.filter((p) => p.x < h.cx).length;
        expect(Math.min(left, plan.length - left), `${name} both sides`).toBeGreaterThanOrEqual(3);
      }
    });
  }
  test('the same product always bursts the same way', () => {
    const h = heroPlace(SCREENS[0].box, SCREENS[0].view, 136, 208);
    expect(planParticles('a', of('Garlic Pickle'), h)).toEqual(planParticles('a', of('Garlic Pickle'), h));
  });
  test('durations are inside the agreed ranges', () => {
    const within = (v: number, lo: number, hi: number) => expect(v >= lo && v <= hi).toBe(true);
    within(JAR_SHOW.select, 150, 200); within(JAR_SHOW.emerge, 450, 600); within(JAR_SHOW.burst, 400, 600);
    within(JAR_SHOW.hold, 1000, 2000); within(JAR_SHOW.fade, 300, 450); within(JAR_SHOW.back, 450, 600);
    expect(JAR_SHOW.safety).toBeGreaterThan(JAR_SHOW.select + JAR_SHOW.emerge + JAR_SHOW.burst + JAR_SHOW.hold + JAR_SHOW.fade + JAR_SHOW.back + 2000);
  });
});
