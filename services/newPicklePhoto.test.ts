import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { hasFrontAndBack, isNewUpload, OLD_PHOTO_SLUGS, PHOTO_SLUGS, productSlug } from './newPicklePhotoRules';
import { buildProductGallerySlides } from './newProductImageGalleryService';
import { CustomerProduct, ProductImageRecord } from '@/types';

const S = 'https://x.supabase.co/storage/v1/object/public/product-images';
const DIR = 'assets/products/pickles';
const product = (id: string, image: string) => ({ id, name: 'x', category: 'Mango', image }) as unknown as CustomerProduct;

test('every photographed pickle has its own front, back and card file, and the app loads exactly those', () => {
  const map = readFileSync('constants/newPicklePhotos.ts', 'utf8');
  const hashes = new Set<string>();
  assert.equal(PHOTO_SLUGS.length, 53);
  for (const slug of PHOTO_SLUGS) {
    for (const file of [`${slug}-front.webp`, `${slug}-back.webp`, `cards/${slug}.webp`]) {
      assert.ok(existsSync(`${DIR}/${file}`) && map.includes(`'${slug}': () => require('../${DIR}/${file}')`), file);
      hashes.add(createHash('sha1').update(readFileSync(`${DIR}/${file}`)).digest('hex'));
    }
  }
  assert.equal(hashes.size, 53 * 3, 'no two files are the same picture');
  for (const slug of OLD_PHOTO_SLUGS) assert.ok(existsSync(`${DIR}/cards/${slug}.webp`), slug);
  assert.equal(readdirSync(DIR).filter((f) => f.endsWith('.webp')).length, 106);
});

test('the product id picks the photographs, and an address alone still finds them', () => {
  assert.equal(productSlug({ id: 'prod-avakaya' }), 'andhra-avakaya');
  assert.equal(productSlug({ id: 'prod-lemon' }), 'classic-lemon');
  assert.equal(productSlug({ id: 'prod-chilli' }), 'green-chilli');
  assert.equal(productSlug({ id: 'prod-gongura-garlic' }), 'gongura-garlic');
  assert.equal(productSlug({ image: `${S}/products/amla-heritage.png` }), 'amla-heritage');
  assert.equal(productSlug({ image: '/assets/picklepro/wood-apple.png' }), 'wood-apple');
  assert.equal(productSlug({ image: `${S}/manufacturer/u/1798102888535-Authentic_Andhra_Garlic_Pickle_Label.png` }), 'sweet-mango');
  assert.equal(productSlug({ image: 'https://images.unsplash.com/photo-1?w=900' }), undefined);
});

test('a product page shows the front, then the back, and nothing else that is old or generic', () => {
  const old = [{ id: '1', productId: 'prod-mint', imageUrl: `${S}/products/mint.png`, label: 'Jar', sortOrder: 0 }] as unknown as ProductImageRecord[];
  const slides = buildProductGallerySlides(product('prod-mint', `${S}/products/mint.png`), old);
  assert.deepEqual(slides.map((s) => [s.photo?.slug, s.photo?.side]), [['mint', 'front'], ['mint', 'back']]);
});

test('a picture the manufacturer uploads later is shown in place of the bundled front', () => {
  const upload = `${S}/manufacturer/u/1900000000000-new-mint.png`;
  assert.ok(isNewUpload(upload));
  const slides = buildProductGallerySlides(product('prod-mint', upload));
  assert.deepEqual([slides[0].uri, slides[1].photo?.side, slides.length], [upload, 'back', 2]);
});

test('a pickle with no new photograph keeps its earlier gallery', () => {
  assert.ok(!hasFrontAndBack(productSlug({ id: 'prod-radish' })));
  const slides = buildProductGallerySlides(product('prod-radish', `${S}/products/radish.png`));
  assert.ok(slides[0].isStudioJar && slides.every((s) => !s.photo));
});
