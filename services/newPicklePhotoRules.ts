/**
 * Which bundled photographs belong to a product. The key is the product's stable slug, taken from its id, or from the
 * picture's address for places (cart and order lines) that know nothing else. Pure rules, so they are unit-testable.
 */
type Hint = { id?: string | null; image?: string | null };

/** Every pickle with a front and a back photograph in assets/products/pickles. */
export const PHOTO_SLUGS = [
  'amla-heritage', 'andhra-avakaya', 'andhra-tomato', 'beetroot', 'boneless-chicken', 'carrot', 'cauliflower',
  'chicken', 'citron', 'classic-lemon', 'coriander', 'cucumber', 'curd-chilli', 'curry-leaves', 'cut-mango',
  'dosakaya', 'drumstick', 'fish', 'garlic', 'garlic-mango', 'ginger', 'gongura', 'gongura-chicken',
  'gongura-garlic', 'gongura-mango', 'gooseberry', 'green-chilli', 'green-mango-thokku', 'indian-olive',
  'jackfruit', 'kakarakaya', 'lime', 'magaya', 'mango-ginger', 'mango-thokku', 'mint', 'mixed-fruit',
  'mixed-vegetable', 'mutton', 'nalla-karam', 'onion', 'orange-peel', 'pandu-mirchi', 'prawn', 'pulihora-gongura',
  'ripe-mango', 'spicy-lemon', 'stuffed-chilli', 'sweet-lemon', 'sweet-mango', 'tamarind', 'usirikaya-niluva',
  'wood-apple',
] as const;

/** No new photographs were supplied for these; their cards keep the earlier catalogue picture. */
export const OLD_PHOTO_SLUGS = ['gongura-prawn', 'radish', 'red-chilli'] as const;

/** Product ids that are not simply "prod-<slug>". */
const SLUG_BY_ID: Record<string, string> = {
  'prod-amla': 'amla-heritage',
  'prod-avakaya': 'andhra-avakaya',
  'prod-chilli': 'green-chilli',
  'prod-lemon': 'classic-lemon',
  'prod-mixed-veg': 'mixed-vegetable',
  'prod-tomato': 'andhra-tomato',
};

/** Photographs uploaded before these ones, which the new fronts replace. A later upload is not in this list. */
const REPLACED_UPLOADS: Record<string, string> = {
  '1798086048205-Ma_Inti_Pachallu_Andhra_Avakaya_Jar.png': 'andhra-avakaya',
  '1798086094060-Magaya_Pickle_Jar_Packaging.png': 'magaya',
  '1798086157627-Authentic_Curry_Leaves_Pickle_Jar.png': 'curry-leaves',
  '1798086338597-Authentic_Andhra_Garlic_Pickle_Label.png': 'garlic',
  '1798086405770-WhatsApp_Image_2026-12-24_at_9.56.29_AM.jpeg': 'stuffed-chilli',
  // Stored against Sweet Mango, although the picture shows the garlic jar.
  '1798102888535-Authentic_Andhra_Garlic_Pickle_Label.png': 'sweet-mango',
};

const path = (uri?: string | null) => (uri ?? '').split('?')[0].split('#')[0];
const known = (slug: string) => [...PHOTO_SLUGS, ...OLD_PHOTO_SLUGS].some((s) => s === slug);

/** A picture the manufacturer uploaded after these photographs were supplied. It is newer, so it is shown. */
export function isNewUpload(uri?: string | null): boolean {
  const p = path(uri);
  return /\/product-images\/manufacturer\//.test(p) && !Object.hasOwn(REPLACED_UPLOADS, p.slice(p.lastIndexOf('/') + 1));
}

export function productSlug(hint: Hint): string | undefined {
  if (hint.id) {
    const slug = SLUG_BY_ID[hint.id] ?? hint.id.replace(/^prod-/, '');
    if (known(slug)) return slug;
  }
  const p = path(hint.image);
  const upload = /\/product-images\/manufacturer\//.test(p) ? REPLACED_UPLOADS[p.slice(p.lastIndexOf('/') + 1)] : undefined;
  const slug = upload ?? /\/(?:product-images\/products|assets\/picklepro)\/([a-z-]+)\.png$/.exec(p)?.[1];
  return slug && known(slug) ? slug : undefined;
}

export const hasFrontAndBack = (slug?: string): slug is string => PHOTO_SLUGS.some((s) => s === slug);
