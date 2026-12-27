import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { productCardKey } from './newProductCardImageRules';

const S = 'https://x.supabase.co/storage/v1/object/public/product-images';

test('every photograph in the catalogue resolves to a bundled display copy', () => {
  const images = [
    { id: 'prod-avakaya' },
    { id: 'prod-garlic', image: `${S}/manufacturer/u/1798086338597-Authentic_Andhra_Garlic_Pickle_Label.png` },
    { id: 'prod-curry-leaves', image: `${S}/manufacturer/u/1798086157627-Authentic_Curry_Leaves_Pickle_Jar.png` },
    { id: 'prod-stuffed-chilli', image: `${S}/manufacturer/u/1798086405770-WhatsApp_Image_2026-12-24_at_9.56.29_AM.jpeg` },
    { id: 'prod-amla', image: `${S}/products/amla-heritage.png` },
    { image: '/assets/picklepro/wood-apple.png' },
    { image: `${S}/manufacturer/u/1798086048205-Ma_Inti_Pachallu_Andhra_Avakaya_Jar.png` },
    { image: `${S}/manufacturer/u/1798086094060-Magaya_Pickle_Jar_Packaging.png` },
  ];
  const map = readFileSync('constants/newProductCardImages.ts', 'utf8');
  for (const hint of images) {
    const key = productCardKey(hint);
    assert.ok(key && map.includes(`'${key}'`) && existsSync(`assets/newbrand/cards/${key}.webp`), JSON.stringify(hint));
  }
});

test('a new or replaced upload has no display copy, so it is shown whole', () => {
  assert.equal(productCardKey({ id: 'prod-garlic', image: `${S}/manufacturer/u/1800000000000-garlic.png` }), undefined);
  assert.equal(productCardKey({ image: `${S}/manufacturer/u/amla-heritage.png` }), undefined);
  assert.equal(productCardKey({ image: 'https://images.unsplash.com/photo-1?w=900' }), undefined);
});
