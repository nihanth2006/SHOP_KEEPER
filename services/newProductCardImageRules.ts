/**
 * Which display copy of a product photograph to show on screen. The copies (assets/newbrand/cards, built by
 * scripts/newMakeProductCardImages.py) frame every jar at the same size; the stored originals are not changed.
 * A photograph with no copy, such as a newly uploaded one, has no key and is shown whole.
 * Pure rules, so they are unit-testable.
 */
import { resolveJarKey, type BrandJarKey } from './newBrandProductImageRules';

type Hint = { id?: string | null; name?: string | null; image?: string | null };

const BRAND_CARD: Record<BrandJarKey, string> = {
  andhraAvakaya: 'brand-andhra-avakaya',
  gongura: 'brand-gongura',
  chicken: 'brand-chicken',
  magaya: 'brand-magaya',
  mangoThokku: 'brand-mango-thokku',
  sweetMango: 'brand-sweet-mango',
};

/** Uploaded photographs that have a copy, by stored file name. A replaced photo gets a new name and no key. */
const UPLOAD_CARD: Record<string, string> = {
  '1798086338597-Authentic_Andhra_Garlic_Pickle_Label.png': 'upload-garlic',
  '1798102888535-Authentic_Andhra_Garlic_Pickle_Label.png': 'upload-garlic', // the same picture, uploaded twice
  '1798086157627-Authentic_Curry_Leaves_Pickle_Jar.png': 'upload-curry-leaves',
  '1798086405770-WhatsApp_Image_2026-12-24_at_9.56.29_AM.jpeg': 'upload-stuffed-chilli',
  // The same artwork as the bundled jar, for places that know only the picture's address.
  '1798086048205-Ma_Inti_Pachallu_Andhra_Avakaya_Jar.png': 'brand-andhra-avakaya',
  '1798086094060-Magaya_Pickle_Jar_Packaging.png': 'brand-magaya',
};

export function productCardKey(hint: Hint): string | undefined {
  const jar = resolveJarKey(hint);
  if (jar) return BRAND_CARD[jar];
  const path = (hint.image ?? '').split('?')[0].split('#')[0];
  const file = path.slice(path.lastIndexOf('/') + 1);
  if (/\/product-images\/manufacturer\//.test(path)) return UPLOAD_CARD[file];
  return /\/(?:product-images\/products|assets\/picklepro)\/([a-z-]+)\.png$/.exec(path)?.[1];
}
