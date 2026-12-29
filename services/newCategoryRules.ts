/** The pickle categories on the customer Home screen. `filterKey` is the category name Explore already understands. */
export type CategoryArt = 'all' | 'mango' | 'chilli' | 'lemon' | 'gongura' | 'nonveg' | 'special' | 'vegetable' | 'fruit';

export const PICKLE_CATEGORIES: readonly { label: string; filterKey: string; art: CategoryArt }[] = [
  { label: 'All Pickles', filterKey: 'All', art: 'all' },
  { label: 'Mango', filterKey: 'Mango', art: 'mango' },
  { label: 'Chilli', filterKey: 'Chilli', art: 'chilli' },
  { label: 'Lemon', filterKey: 'Lemon', art: 'lemon' },
  { label: 'Gongura', filterKey: 'Gongura', art: 'gongura' },
  { label: 'Non-Veg', filterKey: 'Non-Veg', art: 'nonveg' },
  { label: 'Special', filterKey: 'Special', art: 'special' },
  { label: 'Vegetable', filterKey: 'Vegetable', art: 'vegetable' },
  { label: 'Fruit', filterKey: 'Fruit', art: 'fruit' },
];
