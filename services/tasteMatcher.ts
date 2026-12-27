import type {
  CustomerProduct,
  ProductTasteAttributeValues,
  ProductTasteAttributes,
  ProductSizeOption,
  TasteProfile,
  TasteIngredient,
} from '@/types';
import { pickPurchasableSize } from '@/services/newSizeStockRules';

const HEAT_RANK: Record<TasteProfile['heatLevel'], number> = { Mild: 0, Medium: 1, Spicy: 2, 'Extra spicy': 3 };
const TANG_RANK: Record<ProductTasteAttributeValues['tanginess'], number> = { Mild: 0, Balanced: 1, Sharp: 2 };

/** Share of the 100-point score carried by each preference. A preference the product has no data for earns 0. */
export const TASTE_WEIGHTS = { heat: 20, tanginess: 20, oil: 20, ingredients: 25, garlic: 15 } as const;

/** Scores at or above these get the gold highlight. */
export const TASTE_HIGHLIGHT_THRESHOLDS = { strong: 85, good: 70 } as const;

export type TasteMatchTier = 'strong' | 'good' | 'normal';

export function getTasteMatchTier(score: number): TasteMatchTier {
  if (score >= TASTE_HIGHLIGHT_THRESHOLDS.strong) return 'strong';
  return score >= TASTE_HIGHLIGHT_THRESHOLDS.good ? 'good' : 'normal';
}

export interface ResolvedTasteAttributes {
  spiceLevel?: ProductTasteAttributeValues['spiceLevel'];
  tanginess?: ProductTasteAttributeValues['tanginess'];
  oilBase?: ProductTasteAttributeValues['oilBase'];
  heroIngredients: TasteIngredient[];
  /** false = the ingredients name no hero at all; true = they are blank, so nothing is known. */
  heroUnknown: boolean;
  containsGarlic?: boolean;
  nonVegetarian: boolean;
  verified: boolean;
}

export interface TasteRecommendation {
  product: CustomerProduct;
  matchPercentage: number;
  tier: TasteMatchTier;
  /** Preferences this product satisfies. */
  matched: string[];
  /** Where it differs from the preferences, or where information is missing. */
  differences: string[];
  attributes: ResolvedTasteAttributes;
  selectedSize: ProductSizeOption;
  sizes: ProductSizeOption[];
  isAvailable: boolean;
}

export interface TasteExcludedReasons {
  garlicExcluded: number;
  missingPrice: number;
  unverifiableGarlic: number;
}

export interface TasteRecommendationResults {
  recommendations: TasteRecommendation[];
  consideredCount: number;
  eligibleCount: number;
  excludedCount: number;
  outOfStockCount: number;
  excludedReasons: TasteExcludedReasons;
}

const ALLOWED_INGREDIENTS: TasteIngredient[] = ['Mango', 'Gongura', 'Lemon', 'Amla', 'Chilli', 'Tomato'];
const ALLOWED_HEAT_LEVELS: TasteProfile['heatLevel'][] = ['Mild', 'Medium', 'Spicy', 'Extra spicy'];
const ALLOWED_TANGINESS_OPTIONS: TasteProfile['tanginess'][] = ['Mildly tangy', 'Balanced', 'Sharp & sour'];
const ALLOWED_OIL_OPTIONS: TasteProfile['oilBase'][] = ['Sesame oil', 'Groundnut oil', 'Mustard oil'];
const ALLOWED_GARLIC_OPTIONS: TasteProfile['garlicPreference'][] = ['With garlic', 'No garlic / Jain'];

export function validateTasteProfile(
  profile: Partial<TasteProfile> | null | undefined
): { ok: boolean; missing: string[] } {
  if (!profile) return { ok: false, missing: ['heatLevel', 'tanginess', 'oilBase', 'favouriteBase', 'garlicPreference'] };
  const missing: string[] = [];
  if (!ALLOWED_HEAT_LEVELS.includes(profile.heatLevel as TasteProfile['heatLevel'])) missing.push('heatLevel');
  if (!ALLOWED_TANGINESS_OPTIONS.includes(profile.tanginess as TasteProfile['tanginess'])) missing.push('tanginess');
  if (!ALLOWED_OIL_OPTIONS.includes(profile.oilBase as TasteProfile['oilBase'])) missing.push('oilBase');
  const bases = Array.isArray(profile.favouriteBase) ? profile.favouriteBase : [];
  if (bases.length === 0 || !bases.every((base) => ALLOWED_INGREDIENTS.includes(base))) missing.push('favouriteBase');
  if (!ALLOWED_GARLIC_OPTIONS.includes(profile.garlicPreference as TasteProfile['garlicPreference'])) {
    missing.push('garlicPreference');
  }
  return { ok: missing.length === 0, missing };
}

function productSizes(product: CustomerProduct): ProductSizeOption[] {
  const valid = (Array.isArray(product.sizes) ? product.sizes : []).filter(
    (size) => size && typeof size.label === 'string' && size.label.trim() && Number.isFinite(size.price) && size.price > 0
  );
  if (valid.length > 0) return valid;
  const label = product.weightLabel?.trim();
  if (label && Number.isFinite(product.price) && product.price > 0) {
    const m = /^([\d.]+)\s*(g|kg)$/i.exec(label);
    return [{ label, grams: m ? Number(m[1]) * (m[2].toLowerCase() === 'kg' ? 1000 : 1) : 0, price: product.price }];
  }
  return [];
}

export function isProductTasteAttributes(value: unknown): value is ProductTasteAttributes {
  const parsed = parseProductTasteAttributeValues(value);
  if (!parsed || !value || typeof value !== 'object') return false;
  const attributes = value as Record<string, unknown>;
  return ['suggested', 'verified'].includes(String(attributes.verificationStatus));
}

export function parseProductTasteAttributes(value: unknown): ProductTasteAttributes | undefined {
  const parsed = parseProductTasteAttributeValues(value);
  if (!parsed || !value || typeof value !== 'object') return undefined;
  const attributes = value as Record<string, unknown>;
  if (!['suggested', 'verified'].includes(String(attributes.verificationStatus))) return undefined;
  return {
    ...parsed,
    verificationStatus: attributes.verificationStatus as ProductTasteAttributes['verificationStatus'],
    verifiedAt: typeof attributes.verifiedAt === 'string' ? attributes.verifiedAt : undefined,
  };
}

export function parseProductTasteAttributeValues(
  value: unknown
): ProductTasteAttributeValues | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const attributes = value as Record<string, unknown>;
  if (
    !['Mild', 'Medium', 'Spicy', 'Extra spicy'].includes(String(attributes.spiceLevel)) ||
    !['Mild', 'Balanced', 'Sharp'].includes(String(attributes.tanginess)) ||
    !['Sesame', 'Groundnut', 'Mustard'].includes(String(attributes.oilBase)) ||
    !Array.isArray(attributes.heroIngredients) ||
    !attributes.heroIngredients.every((ingredient) => typeof ingredient === 'string') ||
    typeof attributes.containsGarlic !== 'boolean'
  ) {
    return undefined;
  }
  return {
    spiceLevel: attributes.spiceLevel as ProductTasteAttributeValues['spiceLevel'],
    tanginess: attributes.tanginess as ProductTasteAttributeValues['tanginess'],
    oilBase: attributes.oilBase as ProductTasteAttributeValues['oilBase'],
    heroIngredients: attributes.heroIngredients as string[],
    containsGarlic: attributes.containsGarlic,
  };
}

export function parseTasteProfile(value: unknown): TasteProfile | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const profile = value as Record<string, unknown>;
  const favouriteBases = Array.isArray(profile.favouriteBase)
    ? profile.favouriteBase
    : profile.favouriteBase !== undefined
      ? [profile.favouriteBase]
      : [];
  const candidate: Partial<TasteProfile> = {
    heatLevel: profile.heatLevel as TasteProfile['heatLevel'],
    tanginess: profile.tanginess as TasteProfile['tanginess'],
    oilBase: profile.oilBase as TasteProfile['oilBase'],
    favouriteBase: favouriteBases as TasteProfile['favouriteBase'],
    garlicPreference: profile.garlicPreference as TasteProfile['garlicPreference'],
  };
  if (!validateTasteProfile(candidate).ok) {
    return undefined;
  }
  return candidate as TasteProfile;
}

function mapCatalogTangyLevel(
  tangyLevel: CustomerProduct['tangyLevel'] | undefined
): ProductTasteAttributeValues['tanginess'] | undefined {
  if (tangyLevel === 'Low') return 'Mild';
  if (tangyLevel === 'Balanced') return 'Balanced';
  if (tangyLevel === 'Tangy') return 'Sharp';
  return undefined;
}

/** Only an oil the ingredient list names counts. "Oil" alone, or a seed paste, is not enough. */
function oilFromIngredients(ingredients: string): ProductTasteAttributeValues['oilBase'] | undefined {
  if (/\b(sesame|gingelly|til) oil\b/i.test(ingredients)) return 'Sesame';
  if (/\b(groundnut|peanut) oil\b/i.test(ingredients)) return 'Groundnut';
  if (/\bmustard oil\b/i.test(ingredients)) return 'Mustard';
  return undefined;
}

const HERO_PATTERNS: Array<[TasteIngredient, RegExp]> = [
  ['Mango', /\bmango(es)?\b/i],
  ['Gongura', /\bgongura\b/i],
  ['Lemon', /\b(lemons?|limes?|citrons?)\b/i],
  ['Amla', /\b(amla|gooseberry)\b/i],
  ['Chilli', /\bchill?i(es|s)?\b(?!\s+(powder|paste|flakes))/i],
  ['Tomato', /\btomato(es)?\b/i],
];

/**
 * The main ingredients: the first one listed and every one with a stated percentage. Spices, chilli powder or a squeeze of
 * lemon juice further down the list do not make a pickle a "chilli" or "lemon" pickle.
 */
export function heroIngredientsFrom(ingredients: string): TasteIngredient[] {
  const items = ingredients.split(/,(?![^()]*\))/).map((item) => item.trim()).filter(Boolean);
  const main = items.filter((item, index) => index === 0 || /\d+\s*%/.test(item)).join(' | ');
  return HERO_PATTERNS.filter(([, pattern]) => pattern.test(main)).map(([hero]) => hero);
}

function garlicFrom(name: string, ingredients: string): boolean | undefined {
  if (/\b(garlic|vellulli)\b/i.test(`${name} ${ingredients}`)) return true;
  // Blank, or an unnamed blend ("Spices", "Masala"), cannot prove there is no garlic.
  if (!ingredients.trim() || /\b(spices|masala)\b/i.test(ingredients)) return undefined;
  return false;
}

/**
 * The attributes scoring uses. Manufacturer-verified taste_attributes win. Otherwise heat and tanginess come from the
 * catalogue labels, and oil, hero ingredients and garlic from the ingredient list; earlier "suggested" guesses are ignored.
 */
export function resolveTasteAttributes(product: CustomerProduct): ResolvedTasteAttributes {
  const ingredients = (product.ingredients ?? '').trim();
  const nonVegetarian = product.category === 'Non-Veg';
  const saved = product.tasteAttributes;
  if (saved?.verificationStatus === 'verified' && isProductTasteAttributes(saved)) {
    return {
      spiceLevel: saved.spiceLevel,
      tanginess: saved.tanginess,
      oilBase: saved.oilBase,
      heroIngredients: ALLOWED_INGREDIENTS.filter((hero) => saved.heroIngredients.includes(hero)),
      heroUnknown: false,
      containsGarlic: saved.containsGarlic,
      nonVegetarian,
      verified: true,
    };
  }
  return {
    spiceLevel: ALLOWED_HEAT_LEVELS.includes(product.spiceLevel) ? product.spiceLevel : undefined,
    tanginess: mapCatalogTangyLevel(product.tangyLevel),
    oilBase: oilFromIngredients(ingredients),
    heroIngredients: heroIngredientsFrom(ingredients),
    heroUnknown: !ingredients,
    containsGarlic: garlicFrom(product.name ?? '', ingredients),
    nonVegetarian,
    verified: false,
  };
}

/** 0-100. Heat and tanginess lose points by distance; oil and garlic are yes/no; any one chosen hero counts in full. */
export function scoreTaste(preference: TasteProfile, attributes: ResolvedTasteAttributes) {
  let points = 0;
  const matched: string[] = [];
  const differences: string[] = [];

  if (attributes.spiceLevel) {
    const gap = Math.abs(HEAT_RANK[preference.heatLevel] - HEAT_RANK[attributes.spiceLevel]);
    points += (1 - gap / 3) * TASTE_WEIGHTS.heat;
    if (gap === 0) matched.push(`${attributes.spiceLevel} heat`);
    else differences.push(`${attributes.spiceLevel} heat`);
  } else differences.push('Heat level not listed');

  if (attributes.tanginess) {
    const wanted = preference.tanginess === 'Mildly tangy' ? 'Mild' : preference.tanginess === 'Sharp & sour' ? 'Sharp' : 'Balanced';
    const gap = Math.abs(TANG_RANK[wanted] - TANG_RANK[attributes.tanginess]);
    points += (1 - gap / 2) * TASTE_WEIGHTS.tanginess;
    const words = { Mild: 'Mildly tangy', Balanced: 'Balanced tang', Sharp: 'Sharp & sour' }[attributes.tanginess];
    if (gap === 0) matched.push(words);
    else differences.push(words);
  } else differences.push('Tanginess not listed');

  if (attributes.oilBase) {
    if (preference.oilBase === `${attributes.oilBase} oil`) {
      points += TASTE_WEIGHTS.oil;
      matched.push(`${attributes.oilBase} oil`);
    } else differences.push(`${attributes.oilBase} oil`);
  } else differences.push('Oil not listed');

  const heroes = preference.favouriteBase.filter((hero) => attributes.heroIngredients.includes(hero));
  if (heroes.length > 0) {
    points += TASTE_WEIGHTS.ingredients;
    matched.push(...heroes);
  } else if (attributes.heroUnknown) differences.push('Ingredients not listed');
  else differences.push('Different hero ingredient');

  if (attributes.containsGarlic === undefined) differences.push('Garlic not confirmed');
  else if (attributes.containsGarlic === (preference.garlicPreference === 'With garlic')) {
    points += TASTE_WEIGHTS.garlic;
    matched.push(attributes.containsGarlic ? 'With garlic' : 'Garlic-free');
  } else differences.push(attributes.containsGarlic ? 'Contains garlic' : 'No garlic');

  return { score: Math.round(points), matched, differences, heroCount: heroes.length };
}

export function rankTasteProducts(
  products: CustomerProduct[],
  preference: TasteProfile
): TasteRecommendationResults {
  const validation = validateTasteProfile(preference);
  if (!validation.ok) {
    throw new Error(`Please complete all taste preferences (${validation.missing.join(', ')}).`);
  }

  const requireGarlicFree = preference.garlicPreference === 'No garlic / Jain';
  const excludedReasons: TasteExcludedReasons = { garlicExcluded: 0, missingPrice: 0, unverifiableGarlic: 0 };
  const ranked: Array<TasteRecommendation & { heroCount: number }> = [];

  for (const product of products) {
    const sizes = productSizes(product);
    if (sizes.length === 0) {
      excludedReasons.missingPrice += 1;
      continue;
    }
    const attributes = resolveTasteAttributes(product);
    // Dietary rule, not a score: "No garlic / Jain" never shows garlic, or a product that cannot be confirmed free of it.
    if (requireGarlicFree && attributes.containsGarlic !== false) {
      if (attributes.containsGarlic) excludedReasons.garlicExcluded += 1;
      else excludedReasons.unverifiableGarlic += 1;
      continue;
    }

    const sellable = pickPurchasableSize({ ...product, sizes });
    const selectedSize =
      sizes.find((size) => size.label === sellable?.label) ??
      sizes.find((size) => size.label === product.weightLabel) ??
      sizes[0];
    const { score, matched, differences, heroCount } = scoreTaste(preference, attributes);

    ranked.push({
      product,
      matchPercentage: score,
      tier: getTasteMatchTier(score),
      matched,
      differences,
      attributes,
      sizes,
      selectedSize: sellable ? { ...selectedSize, label: sellable.label, price: sellable.cartPrice } : selectedSize,
      // Stock never changes the score; it only decides whether the product can be bought.
      isAvailable: product.isAvailable !== false && product.manualOutOfStock !== true && sellable !== null,
      heroCount,
    });
  }

  ranked.sort(
    (first, second) =>
      second.matchPercentage - first.matchPercentage ||
      second.heroCount - first.heroCount ||
      Number(second.isAvailable) - Number(first.isAvailable) ||
      first.product.name.localeCompare(second.product.name)
  );
  const recommendations: TasteRecommendation[] = ranked.map(({ heroCount: _ignored, ...rest }) => rest);

  return {
    recommendations,
    consideredCount: products.length,
    eligibleCount: recommendations.length,
    excludedCount: excludedReasons.garlicExcluded + excludedReasons.missingPrice + excludedReasons.unverifiableGarlic,
    outOfStockCount: recommendations.filter((item) => !item.isAvailable).length,
    excludedReasons,
  };
}
