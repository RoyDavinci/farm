/**
 * Product details sellers can add beyond the description, chosen by category: weight and size,
 * how to use (steps, a DIY mix), ingredients, care, what's in the box and so on. Buyers see each
 * filled field as its own section on the product page. Every field is optional.
 */
export interface DetailField {
  key: string;
  label: string;
  placeholder: string;
  multiline?: boolean;
}

const f = (key: string, label: string, placeholder: string, multiline = false): DetailField => ({
  key,
  label,
  placeholder,
  multiline,
});

const FIELDS = {
  size: f('size', 'Size, weight or quantity', 'e.g. 1 kg bag, 500 ml bottle, 12 pieces a pack'),
  origin: f('origin', 'Brand or where it comes from', 'e.g. Jos farms, Dangote, made in Aba'),
  freshness: f(
    'freshness',
    'Freshness',
    'e.g. Harvested this morning; best before 2 weeks after delivery',
  ),
  storage: f(
    'storage',
    'How to store it',
    'e.g. Keep in a cool dry place; refrigerate after opening',
    true,
  ),
  prepare: f(
    'prepare',
    'How to cook or prepare',
    'e.g. Wash and soak for 30 minutes, then boil for 20 minutes…',
    true,
  ),
  ingredients: f(
    'ingredients',
    'Ingredients',
    'List what it contains, main ingredient first',
    true,
  ),
  allergens: f('allergens', 'Contains (allergens)', 'e.g. Groundnut, milk, gluten'),
  benefits: f(
    'benefits',
    'What it does',
    'e.g. Brightens skin, clears dark spots, moisturises',
    true,
  ),
  how_to_use: f(
    'how_to_use',
    'How to use',
    'Step by step: how much, how often, how long to leave it on…',
    true,
  ),
  diy: f(
    'diy',
    'DIY mix or recipe',
    'e.g. Mix 1 spoon with honey and lemon to make a face mask; leave on for 15 minutes',
    true,
  ),
  suits: f('suits', 'Best for', 'e.g. Oily and acne-prone skin; all hair types; adults only'),
  cautions: f(
    'cautions',
    'Cautions',
    'e.g. Do a patch test first; avoid the eyes; not for pregnant women',
    true,
  ),
  expiry: f(
    'expiry',
    'Expiry or shelf life',
    'e.g. Use within 6 months of opening; expires 12/2027',
  ),
  fit: f('fit', 'Sizes and fit', 'e.g. UK 8–16, runs small, length 120 cm'),
  material: f('material', 'Material', 'e.g. 100% cotton, Ankara wax print, solid wood'),
  colours: f('colours', 'Colours', 'e.g. Black, wine and gold'),
  care: f(
    'care',
    'Care and cleaning',
    'e.g. Hand wash cold; do not bleach; wipe with a damp cloth',
    true,
  ),
  specs: f('specs', 'Key specs', 'e.g. 128 GB storage, 6 GB RAM, 5000 mAh battery', true),
  in_the_box: f('in_the_box', 'What’s in the box', 'e.g. Phone, charger, cable, case', true),
  warranty: f('warranty', 'Warranty', 'e.g. 6 months seller warranty; no warranty'),
  condition_notes: f(
    'condition_notes',
    'Condition details',
    'For used items: scratches, battery health, what was repaired',
    true,
  ),
  dimensions: f('dimensions', 'Dimensions', 'e.g. 120 × 60 × 75 cm'),
  assembly: f(
    'assembly',
    'Assembly or setting up',
    'e.g. Comes flat-packed; seller can assemble for ₦5,000',
    true,
  ),
  age: f('age', 'Age range', 'e.g. 0–6 months, 3 years and up'),
  safety: f('safety', 'Safety', 'e.g. Small parts, not for under 3s; BPA-free', true),
  author: f('author', 'Author, edition and language', 'e.g. Chinua Achebe, 2nd edition, English'),
  fits: f('fits', 'Fits which vehicles', 'e.g. Toyota Corolla 2009–2013'),
  part_number: f('part_number', 'Part number', 'e.g. 04465-02220'),
  breed: f('breed', 'Breed, age and weight', 'e.g. Red Sokoto goat, 1 year, about 18 kg'),
  health: f('health', 'Health and care', 'e.g. Vaccinated, dewormed last month', true),
};

type Key = keyof typeof FIELDS;
const FOOD: Key[] = [
  'size',
  'origin',
  'freshness',
  'ingredients',
  'allergens',
  'prepare',
  'storage',
  'expiry',
];
const PRODUCE: Key[] = ['size', 'origin', 'freshness', 'prepare', 'storage'];

const byCategory: Record<string, Key[]> = {
  'Food & groceries': FOOD,
  Vegetables: PRODUCE,
  Fruit: PRODUCE,
  Grains: PRODUCE,
  Tubers: PRODUCE,
  Livestock: ['breed', 'origin', 'health'],
  'Beauty & personal care': [
    'size',
    'benefits',
    'how_to_use',
    'diy',
    'ingredients',
    'suits',
    'cautions',
    'expiry',
    'origin',
  ],
  'Fashion & accessories': ['fit', 'material', 'colours', 'care', 'origin', 'condition_notes'],
  'Phones & electronics': ['specs', 'in_the_box', 'warranty', 'condition_notes', 'how_to_use'],
  'Home & kitchen': ['size', 'material', 'how_to_use', 'care', 'in_the_box', 'warranty'],
  Furniture: ['dimensions', 'material', 'assembly', 'care', 'warranty', 'condition_notes'],
  'Baby & kids': ['age', 'size', 'material', 'ingredients', 'how_to_use', 'safety'],
  'Books & stationery': ['author', 'size', 'condition_notes'],
  'Sports & hobbies': ['size', 'material', 'how_to_use', 'in_the_box', 'condition_notes'],
  'Auto & spare parts': ['fits', 'part_number', 'condition_notes', 'warranty', 'how_to_use'],
  'Tools & building materials': ['specs', 'size', 'how_to_use', 'safety', 'in_the_box', 'warranty'],
};
const general: Key[] = ['size', 'material', 'how_to_use', 'care', 'in_the_box', 'condition_notes'];

/** The detail fields for a category, in the order sellers fill them (any other category: general). */
export const detailFieldsFor = (category: string) =>
  (byCategory[category] ?? general).map((k) => FIELDS[k]);

/** Every category's fields, for clients (categories staff add later use `general`). */
export const detailFieldSets = () => ({
  ...Object.fromEntries(Object.keys(byCategory).map((c) => [c, detailFieldsFor(c)])),
  general: general.map((k) => FIELDS[k]),
});

export const detailKeys = new Set(Object.keys(FIELDS));
