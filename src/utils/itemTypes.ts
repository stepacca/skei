import type { AppLanguage } from './i18n';

export interface SubItemTypePreset {
  id: string;
  labelEn: string;
  labelIt: string;
  color: string;
  keywords: string[];
}

export const SUBITEM_TYPE_PRESETS: SubItemTypePreset[] = [
  {
    id: 'meat',
    labelEn: 'Meat & Poultry',
    labelIt: 'Carne e pollame',
    color: '#e11d48',
    keywords: [
      'meat', 'chicken', 'beef', 'pork', 'steak', 'turkey', 'bacon', 'ham', 'sausage', 'salami', 'prosciutto', 'burger', 'veal', 'lamb',
      'carne', 'pollo', 'petto', 'manzo', 'maiale', 'bistecca', 'tacchino', 'pancetta', 'prosciutto', 'salame', 'bresaola', 'salsiccia', 'macinato', 'vitello', 'agnello', 'affettato', 'hamburger',
    ],
  },
  {
    id: 'seafood',
    labelEn: 'Fish & Seafood',
    labelIt: 'Pesce e frutti di mare',
    color: '#0284c7',
    keywords: [
      'fish', 'salmon', 'tuna', 'shrimp', 'prawn', 'cod', 'seafood', 'calamari', 'mussels',
      'pesce', 'salmone', 'tonno', 'gamberi', 'merluzzo', 'orata', 'branzino', 'calamari', 'cozze', 'vongole',
    ],
  },
  {
    id: 'snacks',
    labelEn: 'Snacks & Sweets',
    labelIt: 'Snack e dolci',
    color: '#d97706',
    keywords: [
      'snack', 'snacks', 'chips', 'crisps', 'chocolate', 'cookie', 'cookies', 'biscuit', 'candy', 'sweets', 'cake', 'ice cream', 'nuts', 'popcorn', 'cracker', 'bar',
      'patatine', 'cioccolato', 'cioccolata', 'biscotti', 'dolci', 'merendine', 'torta', 'gelato', 'caramelle', 'taralli', 'salatini', 'frutta secca', 'barretta',
    ],
  },
  {
    id: 'produce',
    labelEn: 'Fruit & Veg',
    labelIt: 'Frutta e verdura',
    color: '#059669',
    keywords: [
      'fruit', 'veg', 'vegetable', 'vegetables', 'produce', 'apple', 'banana', 'tomato', 'potato', 'onion', 'salad', 'lettuce', 'spinach', 'carrot', 'avocado', 'lemon', 'orange', 'berry', 'berries',
      'frutta', 'verdura', 'mela', 'mele', 'banana', 'banane', 'pomodoro', 'pomodori', 'patate', 'cipolla', 'insalata', 'lattuga', 'spinaci', 'carote', 'zucchine', 'melanzane', 'limone', 'arancia', 'fragole', 'ortaggi',
    ],
  },
  {
    id: 'dairy',
    labelEn: 'Dairy & Eggs',
    labelIt: 'Latticini e uova',
    color: '#eab308',
    keywords: [
      'milk', 'cheese', 'yogurt', 'butter', 'egg', 'eggs', 'cream', 'mozzarella', 'parmesan', 'ricotta',
      'latte', 'formaggio', 'parmigiano', 'grana', 'yogurt', 'burro', 'uova', 'panna', 'mozzarella', 'ricotta', 'stracchino', 'latticini',
    ],
  },
  {
    id: 'bakery',
    labelEn: 'Bakery & Bread',
    labelIt: 'Pane e forno',
    color: '#b45309',
    keywords: [
      'bread', 'baguette', 'croissant', 'bakery', 'pastry', 'bun', 'roll', 'focaccia', 'pizza',
      'pane', 'panetteria', 'focaccia', 'pizza', 'brioche', 'cornetto', 'panino', 'grissini',
    ],
  },
  {
    id: 'beverages',
    labelEn: 'Beverages',
    labelIt: 'Bevande',
    color: '#0891b2',
    keywords: [
      'water', 'juice', 'soda', 'cola', 'coffee', 'tea', 'beer', 'wine', 'drink', 'drinks', 'milkshake', 'espresso',
      'acqua', 'succo', 'bibita', 'bibite', 'bevanda', 'bevande', 'caffè', 'caffe', 'thè', 'the', 'birra', 'vino', 'spremuta',
    ],
  },
  {
    id: 'pantry',
    labelEn: 'Pantry & Staples',
    labelIt: 'Dispensa e base',
    color: '#7c3aed',
    keywords: [
      'pasta', 'rice', 'flour', 'sugar', 'salt', 'oil', 'olive oil', 'sauce', 'cereal', 'oats', 'beans', 'lentils', 'tuna can', 'spice', 'vinegar',
      'pasta', 'riso', 'farina', 'zucchero', 'sale', 'olio', 'sugo', 'passata', 'cereali', 'avena', 'fagioli', 'lenticchie', 'spezie', 'aceto', 'scatolame',
    ],
  },
  {
    id: 'frozen',
    labelEn: 'Frozen & Ready',
    labelIt: 'Surgelati e pronti',
    color: '#3b82f6',
    keywords: [
      'frozen', 'ready meal', 'pizza frozen', 'peas',
      'surgelati', 'surgelato', 'congelati', 'piatto pronto', 'lasagna', 'bastoncini',
    ],
  },
  {
    id: 'household',
    labelEn: 'Household',
    labelIt: 'Casa e pulizia',
    color: '#64748b',
    keywords: [
      'detergent', 'soap', 'paper', 'toilet paper', 'tissue', 'sponge', 'trash bag', 'cleaning', 'foil', 'laundry',
      'detersivo', 'sapone', 'carta igienica', 'scottex', 'fazzoletti', 'spugna', 'sacchetti', 'pulizia', 'ammorbidente', 'alluminio', 'casa',
    ],
  },
  {
    id: 'personal_care',
    labelEn: 'Personal Care',
    labelIt: 'Cura personale',
    color: '#db2777',
    keywords: [
      'shampoo', 'toothpaste', 'deodorant', 'razor', 'shower gel', 'skincare', 'cream',
      'shampoo', 'dentifricio', 'deodorante', 'rasoio', 'bagnoschiuma', 'crema', 'igiene',
    ],
  },
  {
    id: 'other',
    labelEn: 'Other',
    labelIt: 'Altro',
    color: '#71717a',
    keywords: [],
  },
];

const PRESET_MAP = new Map(SUBITEM_TYPE_PRESETS.map(p => [p.id, p]));

const CUSTOM_FALLBACK_COLORS = [
  '#4f46e5',
  '#0d9488',
  '#ea580c',
  '#9333ea',
  '#16a34a',
  '#2563eb',
];

export function normalizeItemType(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  // Match preset ID directly
  if (PRESET_MAP.has(lower)) return lower;
  // Match preset label in EN or IT
  for (const preset of SUBITEM_TYPE_PRESETS) {
    if (preset.labelEn.toLowerCase() === lower || preset.labelIt.toLowerCase() === lower) {
      return preset.id;
    }
  }
  return trimmed.slice(0, 60);
}

export function inferSubItemType(name?: string): string | undefined {
  if (!name || typeof name !== 'string') return undefined;
  const lower = name.toLowerCase().trim();
  if (!lower) return undefined;

  for (const preset of SUBITEM_TYPE_PRESETS) {
    if (preset.keywords.length === 0) continue;
    for (const kw of preset.keywords) {
      // Match whole word or clear prefix/substring for multi-word keywords
      if (kw.includes(' ')) {
        if (lower.includes(kw)) return preset.id;
      } else {
        const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|[^a-zà-ü])${escaped}([^a-zà-ü]|$)`, 'i');
        if (re.test(lower)) return preset.id;
      }
    }
  }
  return undefined;
}

export function getLocalizedItemTypeLabel(
  itemType: string | undefined,
  language: AppLanguage
): string {
  if (!itemType) {
    return language === 'it' ? 'Senza tipo' : 'Untyped';
  }
  const normalized = itemType.trim().toLowerCase();
  const preset = PRESET_MAP.get(normalized);
  if (preset) {
    return language === 'it' ? preset.labelIt : preset.labelEn;
  }
  return itemType.trim();
}

export function getItemTypeColor(itemType: string | undefined, index = 0): string {
  if (!itemType) return '#71717a';
  const preset = PRESET_MAP.get(itemType.trim().toLowerCase());
  if (preset) return preset.color;
  // Deterministic hash for custom item types
  let hash = 0;
  for (let i = 0; i < itemType.length; i++) {
    hash = (hash * 31 + itemType.charCodeAt(i)) >>> 0;
  }
  return CUSTOM_FALLBACK_COLORS[(hash + index) % CUSTOM_FALLBACK_COLORS.length];
}
