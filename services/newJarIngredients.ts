/**
 * What flies out of each pickle jar on Explore (components/explore/PickleJarSelectionAnimation.tsx).
 * One line per product, taken from that product's own ingredient list in the catalogue:
 *   main pieces | leaves | spices        each written as picture:count
 * Leaves the recipe does not list are the garnish: curry leaves for tempered pickles, the fruit's own leaf for fruit.
 */
export const INGREDIENT_KEYS = [
  'amla', 'beetroot', 'bittergourd', 'boneless', 'cardamom', 'carrot', 'carrotcoin', 'cauliflower', 'chanadal', 'chicken',
  'chickenpiece', 'chillipowder', 'citron', 'clove', 'coriander', 'cucumber', 'cumin', 'curdchilli', 'curryleaf', 'dicedmango',
  'dill', 'dosakaya', 'drumstick', 'drychilli', 'fennel', 'fenugreek', 'fish', 'garlicbulb', 'garlicclove', 'ginger',
  'gongura', 'gratedmango', 'greenchilli', 'greenleaf', 'greenmango', 'hogplum', 'jackfruit', 'jackpiece', 'jaggery', 'lemon',
  'lemonslice', 'lime', 'mangoginger', 'mangopeelstrip', 'masala', 'mint', 'mustard', 'mutton', 'nigella', 'olive',
  'orangepeel', 'peanut', 'peas', 'pepper', 'prawn', 'radish', 'radishslice', 'rawmango', 'redchilli', 'ripemango',
  'rocksalt', 'sesame', 'shallot', 'stuffedchilli', 'tamarind', 'tomato', 'tomatoslice', 'turmeric', 'turmericpowder', 'turnip',
  'uraddal', 'woodapple',
] as const;
export type IngredientKey = (typeof INGREDIENT_KEYS)[number];
export type IngredientKind = 'main' | 'leaf' | 'spice';
export interface IngredientPiece { key: IngredientKey; kind: IngredientKind; count: number }

const TABLE: Record<string, string> = {
  'Chicken Pickle': 'chicken:2 chickenpiece:3 garlicclove:1 ginger:1 redchilli:1 lemonslice:1 | curryleaf:3 | chillipowder:2 rocksalt:1',
  'Gongura Chicken Pickle': 'chicken:1 chickenpiece:4 garlicclove:2 | gongura:5 | chillipowder:2 rocksalt:1',
  'Gongura Pickle': 'redchilli:3 garlicclove:2 | gongura:7 | mustard:2 chillipowder:1 rocksalt:1',
  'Boneless Chicken Pickle': 'boneless:5 garlicclove:2 ginger:1 redchilli:2 | curryleaf:2 | masala:2 chillipowder:1',
  'Garlic Pickle': 'garlicclove:5 garlicbulb:2 tamarind:1 | curryleaf:3 | mustard:2 fenugreek:1 chillipowder:2',
  'Andhra Avakaya': 'rawmango:5 greenmango:1 redchilli:2 | curryleaf:3 | mustard:3 chillipowder:2',
  'Mutton Pickle': 'mutton:5 ginger:1 garlicclove:2 redchilli:2 | curryleaf:2 | pepper:3 chillipowder:1',
  'Garlic Mango Pickle': 'rawmango:4 garlicclove:3 garlicbulb:1 | greenleaf:3 | mustard:2 chillipowder:2',
  'Mango Thokku': 'gratedmango:5 greenmango:2 redchilli:1 | curryleaf:2 | mustard:2 chillipowder:2',
  'Pandu Mirchi Pickle': 'redchilli:6 tamarind:2 garlicclove:2 | curryleaf:1 | turmericpowder:2 rocksalt:1',
  'Prawn Pickle': 'prawn:5 garlicclove:2 tamarind:1 | curryleaf:3 | pepper:2 chillipowder:2 turmericpowder:1',
  'Gongura Garlic Pickle': 'garlicclove:4 garlicbulb:2 | gongura:6 | fenugreek:2 chillipowder:2',
  'Ginger Pickle': 'ginger:5 tamarind:2 jaggery:2 | curryleaf:2 | chillipowder:3 rocksalt:1',
  'Gongura Prawn Pickle': 'prawn:5 garlicclove:2 | gongura:5 | chillipowder:2 rocksalt:1',
  'Classic Lemon Pickle': 'lemonslice:4 lemon:3 turmeric:1 | greenleaf:3 | fenugreek:2 turmericpowder:1 rocksalt:1 chillipowder:1',
  'Sweet Mango Pickle': 'dicedmango:4 greenmango:1 jaggery:3 | greenleaf:2 | cardamom:3 clove:2 rocksalt:1',
  'Green Mango Thokku': 'greenmango:3 gratedmango:3 jaggery:2 | curryleaf:2 | fenugreek:2 chillipowder:2',
  'Fish Pickle': 'fish:5 garlicclove:2 redchilli:1 tamarind:1 | curryleaf:3 | mustard:2 chillipowder:2',
  'Red Chilli Pickle': 'redchilli:8 tamarind:2 | curryleaf:2 | mustard:2 fenugreek:2',
  'Nalla Karam Pickle': 'drychilli:5 garlicclove:3 tamarind:2 | curryleaf:2 | uraddal:3 cumin:2',
  'Andhra Tomato Pickle': 'tomato:3 tomatoslice:3 garlicclove:2 tamarind:1 | curryleaf:2 | chillipowder:2 rocksalt:1',
  'Gongura Mango Pickle': 'rawmango:3 greenmango:2 | gongura:6 | mustard:2 chillipowder:2',
  'Magaya Pickle': 'mangopeelstrip:5 greenmango:2 | curryleaf:2 | mustard:2 fenugreek:2 rocksalt:1',
  'Usirikaya Niluva Pickle': 'amla:6 turmeric:1 | curryleaf:2 | mustard:2 fenugreek:2 turmericpowder:1',
  'Cut Mango Pickle': 'dicedmango:6 greenmango:1 | curryleaf:2 | mustard:2 fenugreek:2 chillipowder:2',
  'Green Chilli Pickle': 'greenchilli:6 redchilli:2 lemonslice:1 | curryleaf:2 | mustard:2 fenugreek:1 turmericpowder:1',
  'Pulihora Gongura Pickle': 'drychilli:3 peanut:4 | gongura:5 curryleaf:2 | mustard:2 rocksalt:1',
  'Mango Ginger Pickle': 'mangoginger:4 rawmango:3 greenmango:1 | greenleaf:2 | chillipowder:2 rocksalt:1',
  'Mixed Vegetable Pickle': 'carrot:2 carrotcoin:1 cauliflower:3 turnip:2 peas:1 | curryleaf:3 | masala:2 mustard:1',
  'Dosakaya Pickle': 'dosakaya:6 turmeric:1 | curryleaf:2 | mustard:2 fenugreek:2 turmericpowder:1',
  'Spicy Lemon Pickle': 'lemonslice:3 lemon:2 redchilli:3 | greenleaf:2 | chillipowder:2 mustard:1 fenugreek:1',
  'Tamarind Pickle': 'tamarind:6 jaggery:3 | curryleaf:2 | mustard:2 fenugreek:2',
  'Curry Leaves Pickle': 'redchilli:2 tamarind:2 | curryleaf:6 greenleaf:2 | chanadal:3 rocksalt:1',
  'Amla Heritage Pickle': 'amla:5 turmeric:1 | greenleaf:3 | fennel:2 nigella:2 rocksalt:1',
  'Ripe Mango Pickle': 'ripemango:5 jaggery:3 | greenleaf:3 | chillipowder:3 rocksalt:1',
  'Kakarakaya Pickle': 'bittergourd:5 tamarind:2 jaggery:2 | curryleaf:2 | chillipowder:3',
  'Stuffed Chilli Pickle': 'stuffedchilli:6 lemonslice:2 | curryleaf:2 | mustard:2 fennel:2 nigella:1',
  'Mint Pickle': 'greenchilli:3 tamarind:2 | mint:7 | cumin:3 rocksalt:1',
  'Sweet Lemon Pickle': 'lemonslice:3 lemon:2 jaggery:3 ginger:1 | greenleaf:2 | cumin:2 rocksalt:1',
  'Jackfruit Pickle': 'jackpiece:4 jackfruit:2 redchilli:1 | curryleaf:2 | mustard:2 fenugreek:2',
  'Coriander Pickle': 'greenchilli:2 garlicclove:2 lemonslice:1 | coriander:7 | rocksalt:2',
  'Curd Chilli Pickle': 'curdchilli:7 | curryleaf:3 | mustard:2 rocksalt:2',
  'Cauliflower Pickle': 'cauliflower:6 | curryleaf:3 | fennel:2 nigella:2 chillipowder:1',
  'Citron Pickle': 'citron:5 turmeric:1 | greenleaf:3 | mustard:2 rocksalt:1 chillipowder:2',
  'Onion Pickle': 'shallot:6 | curryleaf:3 | mustard:3 chillipowder:2',
  'Carrot Pickle': 'carrot:3 carrotcoin:4 | curryleaf:2 | mustard:2 fennel:2 turmericpowder:1',
  'Drumstick Pickle': 'drumstick:5 tamarind:2 | curryleaf:2 | sesame:3 chillipowder:1 turmericpowder:1',
  'Lime Pickle': 'lime:6 turmeric:1 | greenleaf:3 | fenugreek:2 chillipowder:1 turmericpowder:1',
  'Beetroot Pickle': 'beetroot:6 | curryleaf:3 | pepper:3 mustard:2',
  'Gooseberry Pickle': 'amla:5 greenchilli:2 lemonslice:1 | greenleaf:2 | rocksalt:2 turmericpowder:1',
  'Cucumber Pickle': 'cucumber:6 | dill:4 | mustard:3 turmericpowder:1',
  'Orange Peel Pickle': 'orangepeel:5 tamarind:2 jaggery:2 | greenleaf:2 | chillipowder:2 rocksalt:1',
  'Wood Apple Pickle': 'woodapple:5 | greenleaf:3 | mustard:3 chillipowder:2',
  'Radish Pickle': 'radish:3 radishslice:4 turmeric:1 | curryleaf:2 | mustard:3 turmericpowder:1',
  'Indian Olive Pickle': 'olive:6 | greenleaf:3 | fennel:2 mustard:2 turmericpowder:1',
  'Mixed Fruit Pickle': 'hogplum:3 amla:2 greenmango:1 ripemango:1 jaggery:2 | greenleaf:3 | masala:2 rocksalt:1',
};

const KINDS: IngredientKind[] = ['main', 'leaf', 'spice'];
const parse = (line: string): IngredientPiece[] =>
  line.split('|').flatMap((group, g) =>
    group.trim().split(/\s+/).filter(Boolean).map((item) => {
      const [key, count] = item.split(':');
      return { key: key as IngredientKey, kind: KINDS[g], count: Number(count) };
    }),
  );

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
/** Every configured product, by catalogue name. */
export const JAR_INGREDIENTS: ReadonlyMap<string, IngredientPiece[]> = new Map(
  Object.entries(TABLE).map(([name, line]) => [nameKey(name), parse(line)]),
);

/** Words that put an ingredient in a recipe. Used for a product added to the catalogue later, and to test the table. */
export const RECIPE_WORDS: Partial<Record<IngredientKey, RegExp>> = {
  gongura: /gongura/i, prawn: /prawn/i, fish: /fish/i, mutton: /mutton/i, boneless: /boneless chicken/i, chickenpiece: /chicken/i,
  dicedmango: /diced|cut mango/i, gratedmango: /grated|ground green mango/i, mangopeelstrip: /shaving/i, ripemango: /ripe mango|mixed fruit/i,
  rawmango: /raw mango|green mango/i, mangoginger: /mango ginger/i, lemonslice: /lemon/i, lime: /\blime\b/i, citron: /citron/i,
  orangepeel: /orange/i, garlicclove: /garlic/i, ginger: /ginger/i, shallot: /shallot|onion/i, tomato: /tomato/i, carrot: /carrot/i,
  cauliflower: /cauliflower/i, turnip: /turnip/i, peas: /peas/i, radish: /radish/i, beetroot: /beetroot/i, dosakaya: /dosakaya|yellow cucumber/i,
  cucumber: /(?<!yellow )cucumber/i, bittergourd: /bitter gourd/i, drumstick: /drumstick/i, jackpiece: /jackfruit/i, woodapple: /wood apple/i,
  olive: /olive/i, hogplum: /hog plum/i, amla: /amla|gooseberry/i, tamarind: /tamarind/i, jaggery: /jaggery/i, stuffedchilli: /stuffed/i,
  curdchilli: /buttermilk|curd chilli/i, greenchilli: /green chilli/i, drychilli: /dry chilli|roasted red chilli/i, redchilli: /red chilli|chilli|spicy/i,
  mint: /mint/i, coriander: /coriander/i, dill: /\bdill\b/i, curryleaf: /curry lea/i, peanut: /peanut/i, uraddal: /urad/i, chanadal: /chana/i,
  mustard: /mustard/i, fenugreek: /fenugreek/i, pepper: /pepper/i, cumin: /cumin/i, fennel: /fennel/i, nigella: /nigella|kalonji/i,
  cardamom: /cardamom/i, clove: /\bclove\b/i, sesame: /sesame/i, turmeric: /turmeric/i, rocksalt: /salt/i, chillipowder: /chilli/i,
  turmericpowder: /turmeric/i, masala: /masala|spice/i,
};
/** The same ingredient in another shape. */
export const SAME_AS: Partial<Record<IngredientKey, IngredientKey>> = {
  chicken: 'chickenpiece', garlicbulb: 'garlicclove', lemon: 'lemonslice', tomatoslice: 'tomato', carrotcoin: 'carrot',
  radishslice: 'radish', jackfruit: 'jackpiece', greenmango: 'rawmango',
};
const LEAVES: IngredientKey[] = ['gongura', 'mint', 'coriander', 'dill', 'curryleaf', 'greenleaf'];
const SPICES: IngredientKey[] = ['mustard', 'fenugreek', 'pepper', 'cumin', 'fennel', 'nigella', 'cardamom', 'clove', 'sesame', 'uraddal', 'chanadal', 'rocksalt', 'chillipowder', 'turmericpowder', 'masala'];

function fromRecipe(text: string): IngredientPiece[] {
  const found = (Object.keys(RECIPE_WORDS) as IngredientKey[]).filter((k) => RECIPE_WORDS[k]!.test(text));
  const main = found.filter((k) => !LEAVES.includes(k) && !SPICES.includes(k)).slice(0, 4);
  const leaf = found.filter((k) => LEAVES.includes(k)).slice(0, 1);
  const spice = found.filter((k) => SPICES.includes(k)).slice(0, 3);
  return [
    ...(main.length ? main : (['redchilli'] as IngredientKey[])).map((key, i) => ({ key, kind: 'main' as const, count: i ? 2 : 4 })),
    ...(leaf.length ? leaf : (['curryleaf'] as IngredientKey[])).map((key) => ({ key, kind: 'leaf' as const, count: 3 })),
    ...(spice.length ? spice : (['masala'] as IngredientKey[])).map((key) => ({ key, kind: 'spice' as const, count: 2 })),
  ];
}

export function getJarIngredients(product: { name: string; ingredients?: string; subtitle?: string }): IngredientPiece[] {
  return JAR_INGREDIENTS.get(nameKey(product.name)) ?? fromRecipe([product.name, product.subtitle, product.ingredients].filter(Boolean).join(' '));
}
