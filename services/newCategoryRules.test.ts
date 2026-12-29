import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PICKLE_CATEGORIES } from './newCategoryRules';

const root = path.resolve(__dirname, '..');
/** The names in the live `categories` table. */
const DATABASE = ['Mango', 'Lemon', 'Gongura', 'Chilli', 'Vegetable', 'Fruit', 'Non-Veg', 'Special'];

describe('pickle category pictures', () => {
  it('shows every database category, plus All Pickles, once', () => {
    assert.deepEqual(PICKLE_CATEGORIES.map((c) => c.filterKey).sort(), ['All', ...DATABASE].sort());
  });
  it('gives each category its own real, small WebP picture', () => {
    const card = fs.readFileSync(path.join(root, 'components/customer/newCategoryCard.tsx'), 'utf8');
    const seen = new Set<string>();
    for (const { art } of PICKLE_CATEGORIES) {
      const file = card.match(new RegExp(`\\b${art}: require\\('../../(assets/[^']+)'\\)`))?.[1];
      assert.ok(file, art);
      const data = fs.readFileSync(path.join(root, file));
      assert.equal(data.subarray(8, 12).toString(), 'WEBP', file);
      assert.ok(data.length < 40_000, `${file} is ${data.length} bytes`);
      seen.add(data.toString('base64'));
    }
    assert.equal(seen.size, PICKLE_CATEGORIES.length);
  });
  it('has a name for each category in every language', () => {
    for (const lang of fs.readdirSync(path.join(root, 'locales'))) {
      const names = JSON.parse(fs.readFileSync(path.join(root, 'locales', lang, 'common.json'), 'utf8')).categories;
      for (const { label } of PICKLE_CATEGORIES) assert.ok(names[label], `${lang}: ${label}`);
    }
  });
});
