import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import type { CustomerProduct, TasteProfile } from '@/types';
import {
  parseProductTasteAttributes,
  parseTasteProfile,
  rankTasteProducts,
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

const ALL_56_PRODUCTS = loadRealCatalogProducts();

const BASE_PROFILE: TasteProfile = {
  heatLevel: 'Spicy',
  tanginess: 'Sharp & sour',
  oilBase: 'Sesame oil',
  favouriteBase: ['Mango'],
  garlicPreference: 'No garlic / Jain',
  jarSize: '500 g',
};

describe('Taste Matcher — real 56-product catalog', () => {
  it('loads all 56 catalogue products with valid taste attributes', () => {
    assert.equal(ALL_56_PRODUCTS.length, 56);
    assert.equal(ALL_56_PRODUCTS.every((p) => Boolean(p.tasteAttributes)), true);
    // All products start unstocked (isAvailable: false) before manufacturer release
    assert.equal(ALL_56_PRODUCTS.every((p) => p.isAvailable === false), true);
  });

  it('1. High spice + garlic-free (original bug: all 56 products unstocked)', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      heatLevel: 'Extra spicy',
      favouriteBase: ['Chilli'],
      garlicPreference: 'No garlic / Jain',
    });
    assert.equal(res.consideredCount, 56);
    assert.ok(res.recommendations.length > 0);
    assert.equal(res.outOfStockCount, res.recommendations.length);
    assert.equal(res.recommendations.every((r) => !r.product.tasteAttributes?.containsGarlic), true);
    assert.equal(res.excludedReasons.garlicExcluded, 15);
  });

  it('2. Medium spice preference', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      heatLevel: 'Medium',
      tanginess: 'Balanced',
      favouriteBase: ['Mango'],
      garlicPreference: 'With garlic',
    });
    assert.equal(res.recommendations.length, 56);
    assert.ok(res.recommendations[0].matchPercentage >= 80);
  });

  it('3. Mild spice preference', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      heatLevel: 'Mild',
      tanginess: 'Balanced',
      favouriteBase: ['Amla'],
      garlicPreference: 'No garlic / Jain',
    });
    assert.equal(res.recommendations.length, 41);
    assert.ok(res.recommendations[0].matchPercentage >= 75);
  });

  it('4. High sour / Sharp & sour preference', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      tanginess: 'Sharp & sour',
      favouriteBase: ['Lemon'],
      garlicPreference: 'No garlic / Jain',
    });
    assert.equal(res.recommendations.length, 41);
    assert.equal(res.recommendations[0].product.tasteAttributes?.tanginess, 'Sharp');
  });

  it('5. Low sour / Mildly tangy triggers close-match fallback cleanly', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      heatLevel: 'Mild',
      tanginess: 'Mildly tangy',
      oilBase: 'Groundnut oil',
      favouriteBase: ['Tomato'],
      garlicPreference: 'With garlic',
    });
    assert.equal(res.recommendations.length, 56);
    assert.equal(res.hasPerfectTasteMatch, false);
    assert.equal(res.isCloseMatchFallback, true);
  });

  it('6. Vegetable / Amla & Lemon category-like preferences', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      favouriteBase: ['Amla', 'Lemon'],
      oilBase: 'Sesame oil',
    });
    assert.equal(res.recommendations.length, 41);
    assert.equal(
      res.recommendations
        .slice(0, 10)
        .some((r) => ['Amla', 'Lemon', 'Lime', 'Citron'].some((k) => r.product.name.includes(k))),
      true
    );
  });

  it('7. Mango & Gongura mixed preference with garlic allowed', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      heatLevel: 'Spicy',
      tanginess: 'Sharp & sour',
      oilBase: 'Sesame oil',
      favouriteBase: ['Mango', 'Gongura'],
      garlicPreference: 'With garlic',
    });
    assert.equal(res.recommendations.length, 56);
    assert.ok(res.recommendations[0].matchPercentage >= 80);
  });

  it('8. Tomato preference', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      heatLevel: 'Medium',
      tanginess: 'Sharp & sour',
      oilBase: 'Sesame oil',
      favouriteBase: ['Tomato'],
      garlicPreference: 'With garlic',
    });
    assert.equal(res.recommendations.length, 56);
    assert.ok(res.recommendations[0].product.name.toLowerCase().includes('tomato'));
  });

  it('9. Exact 100% perfect match when catalog matches all 5 criteria', () => {
    const productsWithStock = ALL_56_PRODUCTS.map((p) =>
      p.id === 'prod-avakaya' ? { ...p, isAvailable: true } : p
    );
    const avakaya = productsWithStock.find((p) => p.id === 'prod-avakaya')!;
    const attrs = avakaya.tasteAttributes!;
    const res = rankTasteProducts(productsWithStock, {
      heatLevel: attrs.spiceLevel,
      tanginess:
        attrs.tanginess === 'Sharp'
          ? 'Sharp & sour'
          : attrs.tanginess === 'Mild'
            ? 'Mildly tangy'
            : 'Balanced',
      oilBase: `${attrs.oilBase} oil` as TasteProfile['oilBase'],
      favouriteBase: ['Mango'],
      garlicPreference: attrs.containsGarlic ? 'With garlic' : 'No garlic / Jain',
      jarSize: '500 g',
    });
    assert.equal(res.hasPerfectTasteMatch, true);
    assert.equal(res.isCloseMatchFallback, false);
    assert.equal(res.recommendations[0].matchPercentage, 100);
    assert.equal(res.recommendations[0].isAvailable, true);
  });

  it('10. Rejects missing required answers cleanly via validateTasteProfile & rankTasteProducts', () => {
    assert.equal(validateTasteProfile({ ...BASE_PROFILE, favouriteBase: [] }).ok, false);
    assert.equal(validateTasteProfile({ ...BASE_PROFILE, heatLevel: undefined }).ok, false);
    assert.throws(
      () => rankTasteProducts(ALL_56_PRODUCTS, { ...BASE_PROFILE, favouriteBase: [] }),
      /Please complete all taste preferences/
    );
  });

  it('11. Rejects non-canonical translated labels in parseTasteProfile', () => {
    assert.equal(parseTasteProfile({ ...BASE_PROFILE, heatLevel: 'तीखा' }), undefined);
    assert.deepEqual(parseTasteProfile(BASE_PROFILE), BASE_PROFILE);
  });

  it('12. Re-submitting with different preferences updates ranking immediately', () => {
    const mangoRes = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      favouriteBase: ['Mango'],
      oilBase: 'Sesame oil',
    });
    const gonguraRes = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      heatLevel: 'Spicy',
      tanginess: 'Sharp & sour',
      oilBase: 'Groundnut oil',
      favouriteBase: ['Gongura'],
      garlicPreference: 'With garlic',
    });
    assert.notEqual(mangoRes.recommendations[0].product.id, gonguraRes.recommendations[0].product.id);
  });

  it('13. Incomplete taste metadata on some products does NOT crash or hide all 56 products', () => {
    const mixed = ALL_56_PRODUCTS.map((p, idx) =>
      idx === 0 || idx === 5
        ? { ...p, tasteAttributes: undefined, sizes: [] }
        : p
    );
    const res = rankTasteProducts(mixed, {
      ...BASE_PROFILE,
      garlicPreference: 'With garlic',
    });
    assert.equal(res.recommendations.length, 56);
    assert.equal(res.derivedProfileCount, 2);
    assert.equal(res.recommendations.filter((r) => r.usesDerivedAttributes).length, 2);
  });

  it('14. Unverifiable garlic metadata is excluded for No garlic / Jain', () => {
    const products: CustomerProduct[] = [
      {
        ...ALL_56_PRODUCTS[0],
        id: 'unknown-garlic',
        name: 'Mystery Pickle',
        ingredients: '',
        tasteAttributes: undefined,
      },
      ALL_56_PRODUCTS.find((p) => !p.tasteAttributes?.containsGarlic)!,
    ];
    const res = rankTasteProducts(products, {
      ...BASE_PROFILE,
      garlicPreference: 'No garlic / Jain',
    });
    assert.equal(res.recommendations.length, 1);
    assert.equal(res.excludedReasons.unverifiableGarlic, 1);
  });

  it('15. Empty catalog returns 0 recommendations without throwing', () => {
    const res = rankTasteProducts([], BASE_PROFILE);
    assert.deepEqual(res.recommendations, []);
    assert.equal(res.consideredCount, 0);
    assert.equal(res.hasPerfectTasteMatch, false);
    assert.equal(res.isCloseMatchFallback, false);
  });

  it('16. Missing preferred jar size falls back gracefully to closest size', () => {
    const singleSizeProducts = ALL_56_PRODUCTS.slice(0, 5).map((p) => ({
      ...p,
      sizes: [{ label: '250 g', grams: 250, price: 120 }],
    }));
    const res = rankTasteProducts(singleSizeProducts, {
      ...BASE_PROFILE,
      jarSize: '1 kg',
      garlicPreference: 'With garlic',
    });
    assert.equal(res.preferredSizeAvailable, false);
    assert.equal(res.recommendations.length, 5);
    assert.equal(res.recommendations[0].selectedSize.label, '250 g');
  });

  it('17. Hard dietary filter excludes every garlic product when No garlic / Jain selected', () => {
    const res = rankTasteProducts(ALL_56_PRODUCTS, {
      ...BASE_PROFILE,
      garlicPreference: 'No garlic / Jain',
    });
    for (const rec of res.recommendations) {
      assert.equal(rec.product.tasteAttributes?.containsGarlic, false);
      assert.equal(/garlic|vellulli/i.test(rec.product.ingredients), false);
    }
  });

  it('18. Tie-breaker places in-stock products ahead of out-of-stock products with equal score', () => {
    const a = { ...ALL_56_PRODUCTS[0], isAvailable: false, name: 'A Pickle' };
    const b = {
      ...ALL_56_PRODUCTS[0],
      id: 'prod-b-clone',
      isAvailable: true,
      name: 'Z Pickle',
    };
    const res = rankTasteProducts([a, b], {
      ...BASE_PROFILE,
      garlicPreference: 'With garlic',
    });
    assert.equal(res.recommendations[0].product.id, 'prod-b-clone');
    assert.equal(res.recommendations[0].isAvailable, true);
    assert.equal(res.recommendations[1].isAvailable, false);
  });
});
