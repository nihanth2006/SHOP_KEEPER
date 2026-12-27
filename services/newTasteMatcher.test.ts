import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import type { CustomerProduct, TasteProfile } from '@/types';
import {
  TASTE_WEIGHTS,
  getTasteMatchTier,
  parseProductTasteAttributes,
  parseTasteProfile,
  rankTasteProducts,
  resolveTasteAttributes,
  scoreTaste,
  validateTasteProfile,
} from '@/services/tasteMatcher';

function unquoteSql(value: string): string {
  return value.replace(/''/g, "'");
}

function splitSqlValues(tuple: string): string[] {
  const result: string[] = [];
  let current = '';
  let inString = false;
  for (let i = 0; i < tuple.length; i += 1) {
    const ch = tuple[i];
    if (inString) {
      if (ch === "'" && tuple[i + 1] === "'") {
        current += "''";
        i += 1;
      } else if (ch === "'") {
        inString = false;
        current += ch;
      } else {
        current += ch;
      }
    } else if (ch === "'") {
      inString = true;
      current += ch;
    } else if (ch === ',') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

function parseSqlString(token: string): string {
  const cleaned = token.replace(/::jsonb$/, '').trim();
  if (cleaned.startsWith("'") && cleaned.endsWith("'")) {
    return unquoteSql(cleaned.slice(1, -1));
  }
  return cleaned;
}

function loadRealCatalogProducts(): CustomerProduct[] {
  const sqlPath = resolve(process.cwd(), 'supabase/new_customer_02_catalog_seed.sql');
  const sql = readFileSync(sqlPath, 'utf8');
  const lines = sql
    .split('\n')
    .filter((line) => line.startsWith('insert into public.customer_products'));

  return lines.map((line) => {
    const valuesStart = line.indexOf('values (') + 'values ('.length;
    const valuesEnd = line.indexOf(') on conflict');
    const fields = splitSqlValues(line.slice(valuesStart, valuesEnd));

    const sizesRaw = JSON.parse(parseSqlString(fields[20]));
    const tasteAttrRaw = JSON.parse(parseSqlString(fields[21]));

    return {
      id: parseSqlString(fields[0]),
      name: parseSqlString(fields[1]),
      subtitle: parseSqlString(fields[2]),
      category: parseSqlString(fields[3]),
      categoryId: parseSqlString(fields[4]),
      spiceLevel: parseSqlString(fields[5]) as CustomerProduct['spiceLevel'],
      tangyLevel: parseSqlString(fields[6]) as CustomerProduct['tangyLevel'],
      price: Number(fields[7]),
      weightLabel: parseSqlString(fields[8]),
      rating: Number(fields[9]),
      reviewsCount: Number(fields[10]),
      maker: parseSqlString(fields[11]),
      origin: parseSqlString(fields[12]),
      fssai: parseSqlString(fields[13]),
      image: parseSqlString(fields[14]),
      description: parseSqlString(fields[15]),
      ingredients: parseSqlString(fields[16]),
      storage: parseSqlString(fields[17]),
      allergens: parseSqlString(fields[18]),
      traceability: parseSqlString(fields[19]),
      sizes: sizesRaw,
      // Mirror real DB default before manufacturer stock is assigned/released.
      isAvailable: false,
      manualOutOfStock: false,
      tasteAttributes: parseProductTasteAttributes(tasteAttrRaw),
    };
  });
}

const ALL = loadRealCatalogProducts().map((p) => ({ ...p, isAvailable: true }));
const byId = (id: string) => ALL.find((p) => p.id === id)!;

const prefs = (
  heatLevel: TasteProfile['heatLevel'],
  tanginess: TasteProfile['tanginess'],
  oilBase: TasteProfile['oilBase'],
  favouriteBase: TasteProfile['favouriteBase'],
  garlic: boolean
): TasteProfile => ({ heatLevel, tanginess, oilBase, favouriteBase, garlicPreference: garlic ? 'With garlic' : 'No garlic / Jain' });

/** The four combinations from the brief. */
const COMBOS = [
  prefs('Mild', 'Mildly tangy', 'Sesame oil', ['Mango'], true),
  prefs('Spicy', 'Sharp & sour', 'Groundnut oil', ['Gongura'], false),
  prefs('Medium', 'Balanced', 'Mustard oil', ['Lemon', 'Amla'], true),
  prefs('Extra spicy', 'Sharp & sour', 'Sesame oil', ['Mango', 'Chilli', 'Gongura'], false),
];

describe('Taste Matcher scoring', () => {
  it('weights are 20 / 20 / 20 / 25 / 15 and add to 100', () => {
    assert.deepEqual({ ...TASTE_WEIGHTS }, { heat: 20, tanginess: 20, oil: 20, ingredients: 25, garlic: 15 });
  });

  it('gold tiers start at 85 and 70', () => {
    assert.deepEqual([100, 85, 84, 70, 69, 0].map(getTasteMatchTier), ['strong', 'strong', 'good', 'good', 'normal', 'normal']);
  });

  it('asks five questions: no jar size in validation or in a saved profile', () => {
    assert.deepEqual(validateTasteProfile(undefined).missing, ['heatLevel', 'tanginess', 'oilBase', 'favouriteBase', 'garlicPreference']);
    assert.equal(validateTasteProfile(COMBOS[0]).ok, true);
    // A profile saved by the six-question version still loads; only the old jar size is dropped.
    assert.deepEqual(parseTasteProfile({ ...COMBOS[0], jarSize: '1 kg' }), COMBOS[0]);
  });

  it('adds up the score by hand', () => {
    // Avakaya: Spicy, Sharp, sesame oil, mango, no garlic.
    const a = resolveTasteAttributes(byId('prod-avakaya'));
    assert.equal(scoreTaste(prefs('Spicy', 'Sharp & sour', 'Sesame oil', ['Mango'], false), a).score, 100);
    // Heat one step off (13.33) + tang (20) + wrong oil (0) + mango (25) + garlic wrong (0) = 58.
    assert.equal(scoreTaste(prefs('Medium', 'Sharp & sour', 'Mustard oil', ['Mango'], true), a).score, 58);
  });

  it('gives nothing for missing attributes', () => {
    // Lime lists no oil, so even the right heat, tang, hero and garlic stop at 80.
    const lime = resolveTasteAttributes(byId('prod-lime'));
    assert.equal(lime.oilBase, undefined);
    for (const oil of ['Sesame oil', 'Groundnut oil', 'Mustard oil'] as const) {
      assert.equal(scoreTaste(prefs('Medium', 'Sharp & sour', oil, ['Lemon'], false), lime).score, 80);
    }
    const mixed = resolveTasteAttributes(byId('prod-mixed-fruit'));
    assert.equal(mixed.containsGarlic, undefined);
  });

  it('reads heroes from main ingredients only', () => {
    const heroes = (id: string) => resolveTasteAttributes(byId(id)).heroIngredients;
    assert.deepEqual(heroes('prod-avakaya'), ['Mango']);
    assert.deepEqual(heroes('prod-mixed-fruit'), ['Mango', 'Amla']);
    assert.deepEqual(heroes('prod-gongura-mango'), ['Mango', 'Gongura']);
    for (const id of ['prod-coriander', 'prod-orange-peel', 'prod-ginger', 'prod-tamarind', 'prod-mint']) assert.deepEqual(heroes(id), []);
  });

  it('uses manufacturer-verified attributes when there are any', () => {
    const verified = parseProductTasteAttributes({
      spiceLevel: 'Mild', tanginess: 'Mild', oilBase: 'Mustard', heroIngredients: ['Tomato'], containsGarlic: true, verificationStatus: 'verified',
    });
    const a = resolveTasteAttributes({ ...byId('prod-lime'), tasteAttributes: verified });
    assert.equal(a.oilBase, 'Mustard');
    assert.deepEqual(a.heroIngredients, ['Tomato']);
  });
});

describe('Taste Matcher ranking — 56-product catalogue', () => {
  it('evaluates all 56 for each combination and orders by score', () => {
    for (const p of COMBOS) {
      const r = rankTasteProducts(ALL, p);
      assert.equal(r.consideredCount, 56);
      assert.equal(r.eligibleCount + r.excludedCount, 56);
      const scores = r.recommendations.map((x) => x.matchPercentage);
      assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
      for (const x of r.recommendations) assert.equal(x.tier, getTasteMatchTier(x.matchPercentage));
      assert.deepEqual(rankTasteProducts([...ALL].reverse(), p), r, 'order of the input does not matter');
    }
  });

  it('rankings change with the preferences', () => {
    const tops = COMBOS.map((p) => rankTasteProducts(ALL, p).recommendations.slice(0, 5).map((x) => x.product.id).join());
    assert.equal(new Set(tops).size, 4);
  });

  it('No garlic / Jain never shows garlic or unconfirmed products', () => {
    const r = rankTasteProducts(ALL, COMBOS[1]);
    assert.equal(r.excludedReasons.garlicExcluded, 15);
    assert.equal(r.excludedReasons.unverifiableGarlic, 2);
    assert.equal(r.eligibleCount, 39);
    assert.ok(r.recommendations.every((x) => x.attributes.containsGarlic === false));
  });

  it('keeps all 56 when garlic is wanted, ranking garlic-free ones lower', () => {
    assert.equal(rankTasteProducts(ALL, COMBOS[0]).eligibleCount, 56);
  });

  it('stock changes what can be bought, never the score', () => {
    const scoreMap = (list: CustomerProduct[]) =>
      Object.fromEntries(rankTasteProducts(list, COMBOS[0]).recommendations.map((x) => [x.product.id, x.matchPercentage]));
    const soldOut = ALL.map((p) => ({ ...p, isAvailable: false }));
    assert.deepEqual(scoreMap(soldOut), scoreMap(ALL));
    assert.equal(rankTasteProducts(soldOut, COMBOS[0]).outOfStockCount, 56);
    const oneSize = { ...byId('prod-amla'), sizeStockMap: { '1 kg': 0, '250 g': 0, '500 g': 0 } };
    assert.equal(rankTasteProducts([oneSize], COMBOS[0]).recommendations[0].isAvailable, false);
  });

  it('refuses incomplete preferences and copes with an empty catalogue', () => {
    assert.throws(() => rankTasteProducts(ALL, { ...COMBOS[0], favouriteBase: [] }), /Please complete all taste preferences/);
    assert.equal(rankTasteProducts([], COMBOS[0]).eligibleCount, 0);
  });
});
