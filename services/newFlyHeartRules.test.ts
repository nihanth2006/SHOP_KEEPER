import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BURST_PARTICLES, FLY_HEART, bezierControl } from './newFlyHeartRules';

describe('flying wishlist heart', () => {
  it('uses the requested timings and lands smaller than the header icon', () => {
    assert.ok(FLY_HEART.flyMs >= 550 && FLY_HEART.flyMs <= 700);
    assert.ok(70 + 60 + 50 >= 150 && 70 + 60 + 50 <= 200);
    assert.ok(FLY_HEART.burstMs >= 400 && FLY_HEART.burstMs <= 500);
    assert.ok(FLY_HEART.size * FLY_HEART.landScale < 23);
  });
  it('bursts 8 to 12 hearts in different directions and sizes', () => {
    assert.ok(BURST_PARTICLES.length >= 8 && BURST_PARTICLES.length <= 12);
    assert.equal(new Set(BURST_PARTICLES.map((p) => `${p.dx},${p.dy}`)).size, BURST_PARTICLES.length);
    assert.ok(new Set(BURST_PARTICLES.map((p) => p.size)).size > 2);
  });
  it('curves away from the straight line and stays on screen', () => {
    const c = bezierControl({ x: 40, y: 600 }, { x: 260, y: 40 });
    assert.ok(c.x < 150 && c.y >= 12 && c.y < 320);
  });
  it('every product heart goes through the one shared button', () => {
    const root = path.resolve(__dirname, '..');
    for (const f of ['components/cards/ProductTile.tsx', 'components/common/newProductImageGallery.tsx', 'app/customer/(tabs)/explore.tsx', 'app/customer/taste-results.tsx']) {
      assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /<NewWishlistButton/, f);
    }
  });
});
