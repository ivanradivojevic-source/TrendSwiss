/**
 * Build shop products for DIVSS / ON / FINGO from print-catalog folders.
 * Copies images → public/suppliers/{brand}/{code}/
 * Writes data/{divss|on|fingo}-products.generated.ts
 *
 * Usage: npx tsx scripts/generate-supplier-shop-products.ts
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

type Brand = 'divss' | 'on' | 'fingo';
type Category = 'women' | 'men' | 'children';
type LocaleMap = Record<'de' | 'fr' | 'en' | 'it', string>;

type ModelDef = {
  brand: Brand;
  code: string;
  nameDe: string;
  nameEn: string;
  nameFr: string;
  nameIt: string;
  category: Category;
  folder: string; // absolute or relative to brand root
  heroStem?: string;
  excludeStems?: string[];
  sizes: string[];
  /** Extra source images (e.g. from the customer PowerPoint), inserted right after the hero. */
  extraDir?: string;
  /** Custom description (default: generic "catalog model" text). */
  description?: LocaleMap;
  /** Custom size labels by size id (e.g. '40-41' → '40/41'). */
  sizeLabels?: Record<string, string>;
};

const IMG_MAX = 1200;
const JPEG_Q = 82;

const KIDS_SIZES = [
  '18',
  '19',
  '20',
  '21',
  '22',
  '23',
  '24',
  '25',
  '26',
  '27',
  '28',
  '29',
  '30',
];
const WOMEN_SIZES = ['36', '37', '38', '39', '40', '41'];
const MEN_SIZES = ['40', '41', '42', '43', '44', '45', '46', '47'];

function sizeDefs(ids: string[], labels?: Record<string, string>) {
  return ids.map((id) => {
    const l = labels?.[id] ?? id;
    return { id, label: { de: l, fr: l, en: l, it: l } };
  });
}

function localized(
  de: string,
  en: string,
  fr: string,
  it: string
): LocaleMap {
  return { de, en, fr, it };
}

// ——— ON Vegan Line: descriptions from "ON Hausschuhe Vegan Line Katalog.pptx" ———
const ON_INTRO = localized(
  'Vegan Line – vegane Materialien und PU-Laufsohle aus Polyurethan. Anatomische Passform für Alltag und Zuhause.',
  'Vegan Line – vegan materials and PU outsole made of polyurethane. Anatomical fit for everyday life and at home.',
  'Vegan Line – matériaux véganes et semelle extérieure PU en polyuréthane. Forme anatomique pour le quotidien et la maison.',
  'Vegan Line – materiali vegani e suola in PU (poliuretano). Vestibilità anatomica per ogni giorno e per la casa.'
);
const ON_SIZES_LABEL = localized('Grössen', 'Sizes', 'Tailles', 'Taglie');
const ON_COLORS_LABEL = localized('Farben', 'Colours', 'Couleurs', 'Colori');

function onDescription(
  sizes: string,
  colors: LocaleMap | null,
  note: LocaleMap | null
): LocaleMap {
  const out = {} as LocaleMap;
  for (const l of ['de', 'en', 'fr', 'it'] as const) {
    const parts = [ON_INTRO[l], `${ON_SIZES_LABEL[l]}: ${sizes}`];
    if (colors) parts.push(`${ON_COLORS_LABEL[l]}: ${colors[l]}`);
    out[l] = parts.join('\n') + (note ? `\n\n${note[l]}` : '');
  }
  return out;
}

const ON_KIDS_SIZES_TXT = '19–30';
const ON_WOMEN_SIZES_TXT = '36–41';
const ON_MEN_SIZES_TXT = '40/41, 42, 43, 44, 45, 46/47';
const ON_MEN_SIZE_IDS = ['40-41', '42', '43', '44', '45', '46-47'];
const ON_MEN_SIZE_LABELS: Record<string, string> = { '40-41': '40/41', '46-47': '46/47' };

const ON_NOTE_DESIGN = localized(
  'Wichtiger Hinweis: Der Hersteller ON Schuhe folgt den neuesten europäischen Trends im Hausschuh-Design. Das Design kann sich daher ändern – Farben, Modell und Fertigungsstil bleiben stets gleich. Auf Wunsch sind Anpassungen mit oder ohne rutschfeste Einlage sowie mit anatomischer, Filz- oder EVA-Innensohle möglich.',
  'Important note: the manufacturer ON Schuhe follows the latest European trends in house-slipper design. The design may therefore change – colours, model and manufacturing style always remain the same. On request, adaptations with or without anti-slip insert and with anatomical, felt or EVA insole are possible.',
  "Remarque importante : le fabricant ON Schuhe suit les dernières tendances européennes en matière de design de chaussons. Le design peut donc évoluer – les couleurs, le modèle et le style de fabrication restent toujours les mêmes. Sur demande, des adaptations avec ou sans semelle antidérapante ainsi qu'avec semelle intérieure anatomique, en feutre ou en EVA sont possibles.",
  'Avviso importante: il produttore ON Schuhe segue le ultime tendenze europee nel design delle pantofole. Il design può quindi cambiare – colori, modello e stile di produzione restano sempre gli stessi. Su richiesta sono possibili personalizzazioni con o senza inserto antiscivolo e con soletta anatomica, in feltro o in EVA.'
);
const ON_NOTE_PALETTE_MILA = localized(
  'Unser Hersteller ON Schuhe verfügt über eine grosse Farbpalette eines renommierten italienischen Herstellers veganer Materialien. Wir präsentieren Ihnen das Modell in diesen vier Farben, weisen aber darauf hin, dass eine grosse Farbauswahl zur Verfügung steht.',
  'Our manufacturer ON Schuhe has access to a wide colour palette from a renowned Italian manufacturer of vegan materials. We present the model in these four colours, but please note that a large choice of colours is available.',
  "Notre fabricant ON Schuhe dispose d'une large palette de couleurs d'un fabricant italien renommé de matériaux véganes. Nous vous présentons le modèle dans ces quatre couleurs, mais précisons qu'un grand choix de coloris est disponible.",
  "Il nostro produttore ON Schuhe dispone di un'ampia gamma di colori di un rinomato produttore italiano di materiali vegani. Vi presentiamo il modello in questi quattro colori, ma precisiamo che è disponibile un'ampia scelta di colori."
);
const ON_NOTE_VERA = localized(
  'Wichtiger Hinweis: Der Hersteller betont, dass dieses Modell in einer grossen Farbpalette sowie mit verschiedenen Mustern erhältlich ist, falls Sie sich für ein anderes Aussehen dieses Modells interessieren.',
  'Important note: the manufacturer emphasises that this model is available in a wide colour palette and with various patterns, should you be interested in a different look for this model.',
  'Remarque importante : le fabricant souligne que ce modèle est disponible dans une large palette de couleurs ainsi qu’avec différents motifs, si vous souhaitez un autre aspect de ce modèle.',
  'Avviso importante: il produttore sottolinea che questo modello è disponibile in un’ampia gamma di colori e con diversi motivi, nel caso foste interessati a un aspetto diverso di questo modello.'
);
const ON_NOTE_NOVA = localized(
  'Wichtiger Hinweis: Für dieses Modell verfügt der Hersteller über eine breite Palette an veganen Filzfarben eines hochwertigen italienischen Herstellers.',
  'Important note: for this model the manufacturer has a wide range of vegan felt colours from a high-quality Italian manufacturer.',
  'Remarque importante : pour ce modèle, le fabricant dispose d’une large palette de coloris de feutre végane d’un fabricant italien de haute qualité.',
  'Avviso importante: per questo modello il produttore dispone di un’ampia gamma di colori di feltro vegano di un produttore italiano di alta qualità.'
);
const ON_NOTE_OSKAR = localized(
  'Wichtiger Hinweis: Für das Modell Oskar verfügt unser Hersteller ON Schuhe über eine breite Palette attraktiver Herrenfarben aus aussergewöhnlich hochwertigen Materialien eines renommierten italienischen Filzherstellers.',
  'Important note: for the Oskar model our manufacturer ON Schuhe has a wide range of attractive men’s colours made from exceptionally high-quality materials from a renowned Italian felt manufacturer.',
  'Remarque importante : pour le modèle Oskar, notre fabricant ON Schuhe dispose d’une large palette de coloris masculins attrayants, réalisés dans des matériaux d’une qualité exceptionnelle d’un fabricant de feutre italien renommé.',
  'Avviso importante: per il modello Oskar il nostro produttore ON Schuhe dispone di un’ampia gamma di attraenti colori da uomo realizzati con materiali di qualità eccezionale di un rinomato produttore italiano di feltro.'
);

function stemOf(path: string): string {
  return basename(path).replace(/\.(jpe?g|png|webp)$/i, '');
}

function listImages(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!/\.(jpe?g|png|webp)$/i.test(name)) continue;
    if (name.startsWith('_')) continue;
    if (/\s\(\d+\)\./.test(name)) continue;
    const stem = name.replace(/\.(jpe?g|png|webp)$/i, '').toLowerCase();
    if (seen.has(stem)) continue;
    seen.add(stem);
    out.push(join(dir, name));
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function loadExcludeStemsFromNumbers(
  jsonPath: string,
  excludeNrs: number[]
): string[] {
  if (!excludeNrs.length || !existsSync(jsonPath)) return [];
  try {
    const data = JSON.parse(readFileSync(jsonPath, 'utf8')) as {
      images?: { nr: number; file: string }[];
    };
    const want = new Set(excludeNrs);
    const stems: string[] = [];
    for (const img of data.images ?? []) {
      if (!want.has(img.nr)) continue;
      stems.push(stemOf(img.file).toLowerCase());
    }
    return stems;
  } catch {
    return [];
  }
}

const divssRoot = join(root, 'catalog', 'DIVSS');
const onRoot = join(root, 'catalog', 'ON');
const fingoRoot = join(root, 'catalog', 'FINGO PATOFNE DEČIJE');

const MODELS: ModelDef[] = [
  // ——— DIVSS ———
  {
    brand: 'divss',
    code: '003-3-001',
    nameDe: 'Kinderpantoffeln',
    nameEn: 'Children\'s slippers',
    nameFr: 'Pantoufles enfants',
    nameIt: 'Pantofole bambini',
    category: 'children',
    folder: join(divssRoot, 'Model1 Dečije patofne'),
    heroStem: 'fd3049b6-d9e4-4ef7-a970-0c52fc8cc418',
    excludeStems: loadExcludeStemsFromNumbers(
      join(root, 'catalog', 'divss-source', 'image-numbers.json'),
      [3, 5]
    ),
    sizes: KIDS_SIZES.filter((s) => Number(s) >= 19),
  },
  {
    brand: 'divss',
    code: '003-2-001',
    nameDe: 'Damenclogs Model 3',
    nameEn: 'Women\'s clogs Model 3',
    nameFr: 'Sabots femmes modèle 3',
    nameIt: 'Zoccoli donna modello 3',
    category: 'women',
    folder: join(divssRoot, 'Klompe Model 3'),
    heroStem: '185d617a-2116-42c8-8e3b-63cbca5a82e4',
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-2-002',
    nameDe: 'Damenclogs Model 2',
    nameEn: 'Women\'s clogs Model 2',
    nameFr: 'Sabots femmes modèle 2',
    nameIt: 'Zoccoli donna modello 2',
    category: 'women',
    folder: join(divssRoot, 'Klompe Model2'),
    heroStem: 'bdf32bf3-a3af-4ed5-b96e-3bf23ce04e04',
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-2-003',
    nameDe: 'Damenclogs Model 1',
    nameEn: 'Women\'s clogs Model 1',
    nameFr: 'Sabots femmes modèle 1',
    nameIt: 'Zoccoli donna modello 1',
    category: 'women',
    folder: join(divssRoot, 'Klompe Model1'),
    heroStem: '6206bd10-cff2-4b27-90ce-bae32b72707d',
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-2-004',
    nameDe: 'Damensandalen',
    nameEn: 'Women\'s sandals',
    nameFr: 'Sandales femmes',
    nameIt: 'Sandali donna',
    category: 'women',
    folder: join(divssRoot, 'Sandale zenske'),
    heroStem: '1c29a5a1-caf8-4f43-bb72-f047ab38e83b',
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-2-005',
    nameDe: 'Damenpantoffeln',
    nameEn: 'Women\'s slippers',
    nameFr: 'Pantoufles femmes',
    nameIt: 'Pantofole donna',
    category: 'women',
    folder: join(divssRoot, 'Papuce zenske'),
    heroStem: '356b747e-2613-4c38-ae16-015c903bcb79',
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-1-001',
    nameDe: 'Herrenhausschuhe',
    nameEn: 'Men\'s house slippers',
    nameFr: 'Pantoufles hommes',
    nameIt: 'Pantofole uomo',
    category: 'men',
    folder: join(divssRoot, 'Papuce muske1'),
    heroStem: '3126fd7f-634c-4b8f-80bb-ec58f121532a',
    sizes: MEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-1-002',
    nameDe: 'Herrenhausschuhe',
    nameEn: 'Men\'s house slippers',
    nameFr: 'Pantoufles hommes',
    nameIt: 'Pantofole uomo',
    category: 'men',
    folder: join(divssRoot, 'Papuce muske2'),
    heroStem: 'e5548309-8251-49e5-9506-850c0ce075e4',
    sizes: MEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-4-001',
    nameDe: 'Unisex rot',
    nameEn: 'Unisex red',
    nameFr: 'Unisexe rouge',
    nameIt: 'Unisex rosso',
    category: 'men',
    folder: join(divssRoot, 'Unisex swiss flag', 'Model crveni'),
    heroStem: 'dcec6215-6cef-42a7-ab71-a3c2aba1ef26',
    excludeStems: loadExcludeStemsFromNumbers(
      join(root, 'catalog', 'divss-source', 'image-numbers.json'),
      [55, 52]
    ),
    sizes: MEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-4-002',
    nameDe: 'Unisex grau-rot',
    nameEn: 'Unisex grey-red',
    nameFr: 'Unisexe gris-rouge',
    nameIt: 'Unisex grigio-rosso',
    category: 'men',
    folder: join(divssRoot, 'Unisex swiss flag', 'model sivo crveni'),
    heroStem: '89c7c1f1-09a2-4641-a45d-8e5429b8668c',
    excludeStems: loadExcludeStemsFromNumbers(
      join(root, 'catalog', 'divss-source', 'image-numbers.json'),
      [60]
    ),
    sizes: MEN_SIZES,
  },

  // ——— ON ———
  {
    brand: 'on',
    code: '002-3-001',
    nameDe: 'Luna',
    nameEn: 'Luna',
    nameFr: 'Luna',
    nameIt: 'Luna',
    category: 'children',
    folder: join(onRoot, 'Decije Patofne ON'),
    heroStem: 'ebc956a0-9c72-4d54-8c88-be78941623f0',
    // Screenshotovi telefona (loš kvalitet) — uklonjeni; slike su iz PowerPoint kataloga.
    excludeStems: [
      '219af59c-c4c6-47af-aba4-df861c79d775',
      '25aaea10-6044-4456-a915-50a151c07338',
      '39f597bf-75fb-4181-8d85-a134b6a30f60',
      '57206325-58cf-4fa8-82a0-e1bde81602e5',
      'd9d70987-b5fe-4b0c-8167-dc35780a8b6c',
      'ec1364c2-a110-4ad4-b416-5bdf9e09fb3d',
    ],
    extraDir: join(root, 'catalog', 'on-source', 'pptx', '002-3-001'),
    description: onDescription(
      ON_KIDS_SIZES_TXT,
      localized(
        'Lila · Rosa · Pink · Hellblau · Dunkelblau · Blau',
        'Purple · Light pink · Hot pink · Light blue · Navy · Blue',
        'Violet · Rose clair · Rose vif · Bleu clair · Bleu foncé · Bleu',
        'Viola · Rosa · Fucsia · Azzurro · Blu scuro · Blu'
      ),
      ON_NOTE_DESIGN
    ),
    sizes: KIDS_SIZES.filter((s) => Number(s) >= 19),
  },
  {
    brand: 'on',
    code: '002-3-002',
    nameDe: 'Nori',
    nameEn: 'Nori',
    nameFr: 'Nori',
    nameIt: 'Nori',
    category: 'children',
    folder: join(onRoot, 'Dečije papuče vuna'),
    heroStem: 'f86c4593-6c4d-4f9b-8a9f-d26880183471',
    extraDir: join(root, 'catalog', 'on-source', 'pptx', '002-3-002'),
    description: onDescription(
      ON_KIDS_SIZES_TXT,
      localized(
        'Pink · Rosa · Hellblau · Dunkelblau',
        'Hot pink · Light pink · Light blue · Navy',
        'Rose vif · Rose clair · Bleu clair · Bleu foncé',
        'Fucsia · Rosa · Azzurro · Blu scuro'
      ),
      null
    ),
    sizes: KIDS_SIZES.filter((s) => Number(s) >= 19),
  },
  // Pixi (002-3-003) — nije u PowerPoint katalogu, uklonjen iz shopa:
  // {
  //   brand: 'on',
  //   code: '002-3-003',
  //   nameDe: 'Pixi',
  //   nameEn: 'Pixi',
  //   nameFr: 'Pixi',
  //   nameIt: 'Pixi',
  //   category: 'children',
  //   folder: join(onRoot, 'Klompe ON dečije'),
  //   sizes: KIDS_SIZES.filter((s) => Number(s) >= 19),
  // },
  // Aurora (002-2-001) — privremeno uklonjena iz shopa (nema slajd u PowerPoint katalogu):
  // {
  //   brand: 'on',
  //   code: '002-2-001',
  //   nameDe: 'Aurora',
  //   nameEn: 'Aurora',
  //   nameFr: 'Aurora',
  //   nameIt: 'Aurora',
  //   category: 'women',
  //   folder: join(onRoot, 'Klompe On žensle model3'),
  //   heroStem: '5c11d631-9392-443b-bcd7-406b189c5a90',
  //   excludeStems: loadExcludeStemsFromNumbers(
  //     join(root, 'catalog', 'on-source', 'image-numbers.json'),
  //     [25, 28]
  //   ),
  //   description: onDescription(ON_WOMEN_SIZES_TXT, null, null),
  //   sizes: WOMEN_SIZES,
  // },
  {
    brand: 'on',
    code: '002-2-002',
    nameDe: 'Mila',
    nameEn: 'Mila',
    nameFr: 'Mila',
    nameIt: 'Mila',
    category: 'women',
    folder: join(onRoot, 'Model1 Ženske Papuče vuna'),
    heroStem: 'bd98619d-3dee-498d-a723-9c25c3c9f88b',
    excludeStems: loadExcludeStemsFromNumbers(
      join(root, 'catalog', 'on-source', 'image-numbers.json'),
      [34, 43, 49, 50]
    ),
    extraDir: join(root, 'catalog', 'on-source', 'pptx', '002-2-002'),
    description: onDescription(
      ON_WOMEN_SIZES_TXT,
      localized(
        'Weiss · Grau · Bordeaux · Dunkelblau',
        'White · Grey · Burgundy · Navy',
        'Blanc · Gris · Bordeaux · Bleu foncé',
        'Bianco · Grigio · Bordeaux · Blu scuro'
      ),
      ON_NOTE_PALETTE_MILA
    ),
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'on',
    code: '002-2-003',
    nameDe: 'Vera',
    nameEn: 'Vera',
    nameFr: 'Vera',
    nameIt: 'Vera',
    category: 'women',
    folder: join(onRoot, 'Model2 Ženske papuče'),
    heroStem: 'vera-grau',
    excludeStems: loadExcludeStemsFromNumbers(
      join(root, 'catalog', 'on-source', 'image-numbers.json'),
      [55, 58, 59]
    ),
    extraDir: join(root, 'catalog', 'on-source', 'pptx', '002-2-003'),
    description: onDescription(
      ON_WOMEN_SIZES_TXT,
      localized(
        'Rosa · Pink · Grau · Dunkelblau',
        'Light pink · Hot pink · Grey · Navy',
        'Rose clair · Rose vif · Gris · Bleu foncé',
        'Rosa · Fucsia · Grigio · Blu scuro'
      ),
      ON_NOTE_VERA
    ),
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'on',
    code: '002-2-004',
    nameDe: 'Nova',
    nameEn: 'Nova',
    nameFr: 'Nova',
    nameIt: 'Nova',
    category: 'women',
    folder: join(onRoot, 'Model3 ON papuče vuna ženske'),
    heroStem: '68d1f8c4-f8bc-41e9-86f6-d1c18c455306',
    extraDir: join(root, 'catalog', 'on-source', 'pptx', '002-2-004'),
    description: onDescription(
      ON_WOMEN_SIZES_TXT,
      localized(
        'Braun · Grau · Schwarz · Bordeaux · Dunkelblau · Anthrazit · Pink',
        'Brown · Grey · Black · Burgundy · Navy · Anthracite · Hot pink',
        'Marron · Gris · Noir · Bordeaux · Bleu foncé · Anthracite · Rose vif',
        'Marrone · Grigio · Nero · Bordeaux · Blu scuro · Antracite · Fucsia'
      ),
      ON_NOTE_NOVA
    ),
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'on',
    code: '002-1-001',
    nameDe: 'Oskar',
    nameEn: 'Oskar',
    nameFr: 'Oskar',
    nameIt: 'Oskar',
    category: 'men',
    folder: join(onRoot, 'Model1 ON muske papuce vuna'),
    excludeStems: loadExcludeStemsFromNumbers(
      join(root, 'catalog', 'on-source', 'image-numbers.json'),
      [82]
    ),
    extraDir: join(root, 'catalog', 'on-source', 'pptx', '002-1-001'),
    description: onDescription(
      ON_MEN_SIZES_TXT,
      localized(
        'Braun · Dunkelbraun · Anthrazit · Schwarz · Hellblau · Dunkelblau',
        'Brown · Dark brown · Anthracite · Black · Light blue · Navy',
        'Marron · Brun foncé · Anthracite · Noir · Bleu clair · Bleu foncé',
        'Marrone · Marrone scuro · Antracite · Nero · Azzurro · Blu scuro'
      ),
      ON_NOTE_OSKAR
    ),
    sizeLabels: ON_MEN_SIZE_LABELS,
    sizes: ON_MEN_SIZE_IDS,
  },
  // Privremeno uklonjeno iz shopa (Swiss Wool Unisex) — vrati kad treba:
  // {
  //   brand: 'on',
  //   code: '002-4-001',
  //   nameDe: 'Swiss Wool Unisex',
  //   nameEn: 'Swiss Wool Unisex',
  //   nameFr: 'Swiss Wool unisexe',
  //   nameIt: 'Swiss Wool unisex',
  //   category: 'men',
  //   folder: join(onRoot, 'Univerzalne vuna swiss papuče'),
  //   sizes: MEN_SIZES,
  // },

  // ——— FINGO ———
  {
    brand: 'fingo',
    code: '001-3-001',
    nameDe: 'Junior Star',
    nameEn: 'Junior Star',
    nameFr: 'Junior Star',
    nameIt: 'Junior Star',
    category: 'children',
    folder: join(fingoRoot, 'Model1 Dečije patofne FINGO'),
    heroStem: '61eb1f9f-0a4c-42ff-9630-c46f1d90e27f', // pink, girls + bears (Rosa 2)
    sizes: KIDS_SIZES,
  },
  {
    brand: 'fingo',
    code: '001-3-002',
    nameDe: 'Junior Star Model 3',
    nameEn: 'Junior Star Model 3',
    nameFr: 'Junior Star modèle 3',
    nameIt: 'Junior Star modello 3',
    category: 'children',
    folder: join(fingoRoot, 'Model3 Dečije patofne FINGO'),
    sizes: KIDS_SIZES,
  },
];

async function publishImage(
  absPath: string,
  outAbs: string
): Promise<void> {
  mkdirSync(dirname(outAbs), { recursive: true });
  try {
    await sharp(absPath)
      .rotate()
      .resize(IMG_MAX, IMG_MAX, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: JPEG_Q, mozjpeg: true })
      .toFile(outAbs);
  } catch {
    copyFileSync(absPath, outAbs.replace(/\.jpg$/i, extname(absPath)));
  }
}

function brandLabel(brand: Brand): string {
  if (brand === 'divss') return 'DIVSS';
  if (brand === 'on') return 'ON';
  return 'FINGO';
}

function descriptionFor(m: ModelDef): LocaleMap {
  if (m.description) return m.description;
  const b = brandLabel(m.brand);
  return localized(
    `${m.nameDe} von ${b}. Katalogmodell für die Schweiz.`,
    `${m.nameEn} by ${b}. Catalog model for Switzerland.`,
    `${m.nameFr} de ${b}. Modèle catalogue pour la Suisse.`,
    `${m.nameIt} di ${b}. Modello catalogo per la Svizzera.`
  );
}

async function buildProduct(m: ModelDef) {
  let files = listImages(m.folder);
  const exclude = new Set((m.excludeStems || []).map((s) => s.toLowerCase()));

  // Hero for 003-4-002 may live in sibling folder
  if (m.code === '003-4-002' && m.heroStem) {
    const heroDir = join(divssRoot, 'Unisex swiss flag', 'Model crveni');
    const hit = listImages(heroDir).find(
      (f) => stemOf(f).toLowerCase() === m.heroStem!.toLowerCase()
    );
    if (hit) files = [hit, ...files];
  }

  files = files.filter((f) => !exclude.has(stemOf(f).toLowerCase()));
  if (!files.length) {
    console.warn(`SKIP empty: ${m.brand} ${m.code} (${m.folder})`);
    return null;
  }

  // Order: hero first
  if (m.heroStem) {
    const idx = files.findIndex(
      (f) => stemOf(f).toLowerCase() === m.heroStem!.toLowerCase()
    );
    if (idx > 0) {
      const [hero] = files.splice(idx, 1);
      files.unshift(hero);
    }
  }

  // Extra images (customer PowerPoint) go right after the hero.
  if (m.extraDir) {
    const have = new Set(files);
    const extra = listImages(m.extraDir).filter((f) => !have.has(f));
    files.splice(1, 0, ...extra);
  }

  const pubDir = join(root, 'public', 'suppliers', m.brand, m.code);
  mkdirSync(pubDir, { recursive: true });
  const publicPaths: string[] = [];

  for (const abs of files) {
    const hash = createHash('sha1').update(abs).digest('hex').slice(0, 12);
    const outName = `${hash}.jpg`;
    const outAbs = join(pubDir, outName);
    if (!existsSync(outAbs)) {
      await publishImage(abs, outAbs);
    }
    publicPaths.push(`/suppliers/${m.brand}/${m.code}/${outName}`);
  }

  const colorId = 'default';
  const variants = m.sizes.map((size) => ({
    size,
    color: colorId,
    sku: `${m.brand.toUpperCase()}-${m.code}-${size}`,
    priceCHF: null as number | null,
    stock: 1,
  }));

  const slug = `${m.brand}-${m.code}`.toLowerCase();
  return {
    id: slug,
    slug,
    category: m.category,
    brand: m.brand,
    articleNumber: m.code,
    name: localized(m.nameDe, m.nameEn, m.nameFr, m.nameIt),
    description: descriptionFor(m),
    image: publicPaths[0],
    images: publicPaths,
    sizes: sizeDefs(m.sizes, m.sizeLabels),
    colors: [{ id: colorId, label: '—', hex: '#737373' }],
    variants,
  };
}

function writeGenerated(brand: Brand, products: unknown[]) {
  const out = join(root, 'data', `${brand}-products.generated.ts`);
  const body =
    `/* AUTO-GENERATED by scripts/generate-supplier-shop-products.ts */\n` +
    `// No type import here (generated file).\n` +
    `export const ${brand}Products = ${JSON.stringify(products, null, 2)};\n`;
  writeFileSync(out, body, 'utf8');
  console.log(`${brand}: ${products.length} products → ${out}`);
}

async function main() {
  const byBrand: Record<Brand, unknown[]> = { divss: [], on: [], fingo: [] };

  for (const m of MODELS) {
    const p = await buildProduct(m);
    if (p) byBrand[m.brand].push(p);
  }

  writeGenerated('divss', byBrand.divss);
  writeGenerated('on', byBrand.on);
  writeGenerated('fingo', byBrand.fingo);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
