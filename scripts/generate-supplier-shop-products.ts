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

// ——— DIVSS: names/codes/descriptions from "DIVSS Katalog .pptx" ———
const DIVSS_PPTX = join(root, 'catalog', 'divss-source', 'pptx');
const DIVSS_MEN_SIZE_IDS = ['40-41', '42', '43', '44', '45', '46-47'];
const DIVSS_MEN_SIZE_LABELS: Record<string, string> = {
  '40-41': '40/41',
  '46-47': '46/47',
};
const AROSA_SIZES = ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46'];

const MODELS: ModelDef[] = [
  // ——— DIVSS (PPTX 2026/2027) ———
  {
    brand: 'divss',
    code: '003-3-001',
    nameDe: 'Lammi',
    nameEn: 'Lammi',
    nameFr: 'Lammi',
    nameIt: 'Lammi',
    category: 'children',
    folder: join(DIVSS_PPTX, '003-3-001'),
    description: localized(
      'Kinder-Hausschuh mit Fellfutter. Weiches Fellfutter mit hohem Kragen, Klettverschluss, verstärkte Zehenkappe. Farbe: Braun / Dunkelgrau.\nGrössen: 18–30',
      'Children\'s house slipper with fur lining. Soft high collar, Velcro closure, reinforced toe cap. Colours: brown / dark grey.\nSizes: 18–30',
      'Chausson enfant avec doublure fourrure. Col haut, fermeture Velcro, bout renforcé. Couleurs : brun / gris foncé.\nTailles : 18–30',
      'Pantofola bambini con fodera in pelliccia. Collo alto, chiusura a strappo, punta rinforzata. Colori: marrone / grigio scuro.\nTaglie: 18–30'
    ),
    sizes: KIDS_SIZES,
  },
  {
    brand: 'divss',
    code: '003-3-002',
    nameDe: 'Rigi',
    nameEn: 'Rigi',
    nameFr: 'Rigi',
    nameIt: 'Rigi',
    category: 'children',
    folder: join(DIVSS_PPTX, '003-3-002'),
    description: localized(
      'Kinder-Hausschuh aus Wolle. Natürliche Wolle, warm und atmungsaktiv, Klettverschluss, wechselbare Einlage aus Wollfilz. Farben: Rot, Marineblau, Grau, Rosa, Flieder.\nGrössen: 18–30',
      'Children\'s wool house slipper. Natural wool, warm and breathable, Velcro, replaceable wool-felt insole. Colours: red, navy, grey, pink, lilac.\nSizes: 18–30',
      'Chausson enfant en laine. Laine naturelle, chaud et respirant, Velcro, semelle en feutre de laine interchangeable. Couleurs : rouge, marine, gris, rose, lilas.\nTailles : 18–30',
      'Pantofola bambini in lana. Lana naturale, calda e traspirante, chiusura a strappo, soletta in feltro di lana intercambiabile. Colori: rosso, blu navy, grigio, rosa, lilla.\nTaglie: 18–30'
    ),
    sizes: KIDS_SIZES,
  },
  {
    brand: 'divss',
    code: '003-2-001',
    nameDe: 'Nuvola',
    nameEn: 'Nuvola',
    nameFr: 'Nuvola',
    nameIt: 'Nuvola',
    category: 'women',
    folder: join(DIVSS_PPTX, '003-2-001'),
    description: localized(
      'Nuvola – Wollfilz-Clog für Damen. Breite Farbpalette (Beige, Grau, Blau, Grün, Senfgelb, Orange, Bordeaux u. a.).\nGrössen: 36–41',
      'Nuvola – women\'s wool-felt clog. Wide colour range (beige, grey, blue, green, mustard, orange, Bordeaux and more).\nSizes: 36–41',
      'Nuvola – sabot femme en feutre de laine. Large palette de couleurs (beige, gris, bleu, vert, moutarde, orange, bordeaux, etc.).\nTailles : 36–41',
      'Nuvola – zoccolo donna in feltro di lana. Ampia gamma di colori (beige, grigio, blu, verde, senape, arancio, bordeaux, ecc.).\nTaglie: 36–41'
    ),
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-2-002',
    nameDe: 'Swiss Cross',
    nameEn: 'Swiss Cross',
    nameFr: 'Swiss Cross',
    nameIt: 'Swiss Cross',
    category: 'women',
    folder: join(DIVSS_PPTX, '003-2-002'),
    heroStem: 'swiss-cross-hero', // alpine lifestyle (Swiss cross)
    excludeStems: ['pptx-image31'], // tekstura platna / nije proizvod
    description: localized(
      'Swiss Cross – Damen-Hausschuh im Rot der Schweizer Flagge. Hohe Qualität und Tragkomfort; auf Wunsch weitere Materialien und Farben.\nGrössen: 36–41',
      'Swiss Cross – women\'s house slipper in Swiss-flag red. High quality and comfort; other materials and colours on request.\nSizes: 36–41',
      'Swiss Cross – chausson femme rouge drapeau suisse. Haute qualité et confort ; autres matières et couleurs sur demande.\nTailles : 36–41',
      'Swiss Cross – pantofola donna rosso bandiera svizzera. Alta qualità e comfort; altri materiali e colori su richiesta.\nTaglie: 36–41'
    ),
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-2-003',
    nameDe: 'Damen-Holzschuhe',
    nameEn: 'Women\'s wooden clogs',
    nameFr: 'Sabots femmes en bois',
    nameIt: 'Zoccoli donna in legno',
    category: 'women',
    folder: join(DIVSS_PPTX, '003-2-003'),
    heroStem: 'holzschuhe-hero', // DIVSS promo (navy wood clogs)
    description: localized(
      'Damen-Holzschuhe – handgefertigte Holzschuhe und Clogs aus bestem Holz und Naturleder. Ausgewählt für den Schweizer Markt.\nGrössen: 36–41 (je nach Modell). Bei Interesse am Holzschuh-Programm aktuellen Katalog anfragen.',
      'Women\'s wooden clogs – handcrafted wood clogs from fine wood and natural leather. Selected for the Swiss market.\nSizes: 36–41 (depending on model). Ask for the current catalogue for the wood-clog range.',
      'Sabots femmes en bois – sabots artisanaux en bois et cuir naturel. Sélectionnés pour le marché suisse.\nTailles : 36–41 (selon modèle). Demandez le catalogue actuel pour le programme bois.',
      'Zoccoli donna in legno – zoccoli artigianali in legno e pelle naturale. Selezionati per il mercato svizzero.\nTaglie: 36–41 (a seconda del modello). Richiedete il catalogo attuale della linea legno.'
    ),
    sizes: WOMEN_SIZES,
  },
  {
    brand: 'divss',
    code: '003-1-003',
    nameDe: 'Alpino',
    nameEn: 'Alpino',
    nameFr: 'Alpino',
    nameIt: 'Alpino',
    category: 'men',
    folder: join(DIVSS_PPTX, '003-1-003'),
    description: localized(
      'Alpino – Wollfilz-Clog für Herren. Farbvielfalt: Grau, Anthrazit, Taupe, Braun, Oliv, Marineblau, Schwarz u. a.\nGrössen: 40/41–46/47',
      'Alpino – men\'s wool-felt clog. Colours include grey, anthracite, taupe, brown, olive, navy, black and more.\nSizes: 40/41–46/47',
      'Alpino – sabot homme en feutre de laine. Couleurs : gris, anthracite, taupe, brun, olive, marine, noir, etc.\nTailles : 40/41–46/47',
      'Alpino – zoccolo uomo in feltro di lana. Colori: grigio, antracite, taupe, marrone, oliva, blu navy, nero, ecc.\nTaglie: 40/41–46/47'
    ),
    sizes: DIVSS_MEN_SIZE_IDS,
    sizeLabels: DIVSS_MEN_SIZE_LABELS,
  },
  {
    brand: 'divss',
    code: '003-1-004',
    nameDe: 'Montana',
    nameEn: 'Montana',
    nameFr: 'Montana',
    nameIt: 'Montana',
    category: 'men',
    folder: join(DIVSS_PPTX, '003-1-004'),
    heroStem: 'montana-hero',
    description: localized(
      'Montana – Wollfilz-Hausschuh für Herren. Dieselbe Farbpalette wie Alpino (Hellgrau, Grau, Anthrazit, Schwarz, Taupe, Braun, Oliv, Marineblau).\nGrössen: 40/41–46/47',
      'Montana – men\'s wool-felt house slipper. Same colour palette as Alpino (light grey, grey, anthracite, black, taupe, brown, olive, navy).\nSizes: 40/41–46/47',
      'Montana – chausson homme en feutre de laine. Même palette qu’Alpino (gris clair, gris, anthracite, noir, taupe, brun, olive, marine).\nTailles : 40/41–46/47',
      'Montana – pantofola uomo in feltro di lana. Stessa palette di Alpino (grigio chiaro, grigio, antracite, nero, taupe, marrone, oliva, blu navy).\nTaglie: 40/41–46/47'
    ),
    sizes: DIVSS_MEN_SIZE_IDS,
    sizeLabels: DIVSS_MEN_SIZE_LABELS,
  },
  {
    brand: 'divss',
    code: '003-4-004',
    nameDe: 'Rekrut',
    nameEn: 'Rekrut',
    nameFr: 'Rekrut',
    nameIt: 'Rekrut',
    category: 'men',
    folder: join(DIVSS_PPTX, '003-4-004'),
    heroStem: 'pptx-image49', // 4. slika → naslovna
    description: localized(
      'Rekrut – Unisex-Unikat aus originalen Schweizer Armeedecken (Wollfilz). Ein Stück Geschichte; ideal als Werbeartikel oder Geschenk.\nGrössen: 41–46',
      'Rekrut – unique unisex slipper made from original Swiss army blankets (wool felt). A piece of history; ideal as a promo item or gift.\nSizes: 41–46',
      'Rekrut – chausson unisexe unique en couvertures d’armée suisses d’origine (feutre de laine). Un morceau d’histoire ; idéal en objet promo ou cadeau.\nTailles : 41–46',
      'Rekrut – pantofola unisex unica da coperte originali dell’esercito svizzero (feltro di lana). Un pezzo di storia; ideale come articolo promo o regalo.\nTaglie: 41–46'
    ),
    sizes: ['41', '42', '43', '44', '45', '46'],
  },
  {
    brand: 'divss',
    code: '003-4-005',
    nameDe: 'Arosa',
    nameEn: 'Arosa',
    nameFr: 'Arosa',
    nameIt: 'Arosa',
    category: 'men',
    folder: join(DIVSS_PPTX, '003-4-005'),
    description: localized(
      'Arosa – Unisex-Filzclog mit Schnalle, Wollfilz oder Vegan-Filz. Langjährig bewährt; 11 Farben (u. a. Braun, Dunkelblau, Hellgrau, Dunkelgrau, Rosa, Bordeaux, Lila, Pink, Weiss, Grün, Schwarz).\nGrössen: 36–46',
      'Arosa – unisex felt clog with buckle, wool felt or vegan felt. Long proven; 11 colours (brown, navy, light/dark grey, pink, Bordeaux, lilac, hot pink, white, green, black and more).\nSizes: 36–46',
      'Arosa – sabot unisexe en feutre avec boucle, feutre de laine ou végane. Éprouvé ; 11 couleurs (brun, marine, gris clair/foncé, rose, bordeaux, lilas, rose vif, blanc, vert, noir, etc.).\nTailles : 36–46',
      'Arosa – zoccolo unisex in feltro con fibbia, feltro di lana o vegano. Collaudato; 11 colori (marrone, blu navy, grigio chiaro/scuro, rosa, bordeaux, lilla, fucsia, bianco, verde, nero, ecc.).\nTaglie: 36–46'
    ),
    sizes: AROSA_SIZES,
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
    heroStem: 'pptx-image09', // 3. sleva → glavna
    // Screenshotovi telefona + stara naslovna (1.) uklonjeni.
    excludeStems: [
      'ebc956a0-9c72-4d54-8c88-be78941623f0', // 1. sleva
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
    heroStem: 'pptx-image18', // 5. sleva → glavna
    excludeStems: [
      'f86c4593-6c4d-4f9b-8a9f-d26880183471', // stara 1.
      '9e8c4b13-7fa5-4129-a480-cc7f506cf0ee', // 7
      'a60a5be1-27fd-408d-bb70-ce6fdc75ea5a', // 8
      'c754016c-cc05-4868-8158-cc5b325a6a3b', // 9
      'f20880dd-f97d-4436-bbeb-3d4d2f6123ab', // 10
    ],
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
    heroStem: 'pptx-image20', // 2. sleva u galeriji → glavna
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
    heroStem: 'pptx-image37', // 4. sleva u originalnoj galeriji → glavna / naslovna / #1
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
    heroStem: 'pptx-image50', // 7. sleva → glavna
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
    // Junior Star galerija: uklonjene loše/višak slike po poziciji (sleva).
    excludeStems: [
      'pptx-image4',
      '02274cd9-a9bf-4af1-8363-00c704efaaad',
      '09a33dce-50e9-4ecb-bd5b-63d1a2e0b9ab',
      '26daa909-6831-4660-9b37-f1a74ee34140',
      '35008e01-b20e-4422-8ed1-95b7a3acd07e',
      '36628b8a-cf14-453b-97ac-973d99019f92',
      '3e20e85e-04ff-45ea-b86b-8092859cf6c5',
      // 10,11,13–16,18–20,22–36 (trenutni redosled)
      '49794d8a-5859-4459-97c6-6139cb9fdacc',
      '524aadac-857c-4380-bf89-07d7b5ba1626',
      '7aa7ecfd-24e5-454b-af04-3cd935040dc5',
      '7b601e83-355a-461b-93e1-976031d9d7d0',
      '800d58e8-e2a6-4d30-adec-ba7fc8d3ea49',
      '828266a0-b5fc-46ad-81fa-051e33c2fca2',
      '850056ff-0bc3-49c4-9bf5-bb1252911db3',
      '88db0edf-fa5a-4eb4-9746-69586ac181a6',
      '9b349490-1c74-4a49-ae54-8690b1b0e6cd',
      'a12f5e35-0e3f-4b6c-8b8e-3af4dc8720e2',
      'b2642ca5-3397-4b0c-8eb0-935c20405501',
      'b2ca0e3b-5d35-431b-a12b-a982f821faf8',
      'b7f0d1f7-f776-44df-8218-ebc705b805db',
      'bb96240b-f0bb-4d51-b145-de0f542fb791',
      'c1e7d93a-c941-429b-95d8-8af2334d370a',
      'c2a888c9-3ac3-4073-a05f-277562b5379d',
      'c6b117b0-6702-4a6c-a0e9-6416bba91890',
      'd561f1aa-037f-434b-8dea-b1abf0014c64',
      'd8cd398f-d6b5-4336-a912-bf792803cdbd',
      'df123426-0fab-48d6-815f-7675a135d0ff',
      'e45847f7-8654-4c2d-aff1-879beb8bc9a5',
      'ebbd7ac3-3577-463b-bcf4-cf2e801fd056',
      'ee8b69f0-bbb6-4c90-bf8f-883e8618c07e',
      'f0695012-ac0d-4885-96b7-e7051ddefce0',
    ],
    extraDir: join(root, 'catalog', 'fingo-source', 'pptx', '001-3-001'),
    description: localized(
      'Junior Star – Kinderschuhe / Hausschuhe. Dreilagiges Obermaterial (Baumwolle / Baumwolle+Polyester), verstärkte Ferse, anatomische Einlegesohle (EVA + Naturleder), aufgenähte TR-Laufsohle.\nFarben: Rosa 1 · Rosa 2 · Lila · Dunkelblau · Hellblau 1 · Hellblau 2 · Grau.\nGrössen: 18–30 · Kollektion Herbst/Winter. Individuelles Design auf Anfrage.',
      'Junior Star – children\'s house slippers. Three-layer upper (cotton / cotton+polyester), reinforced heel, anatomical insole (EVA + natural leather), stitched-on TR outsole.\nColours: Pink 1 · Pink 2 · Lilac · Navy · Light blue 1 · Light blue 2 · Grey.\nSizes: 18–30 · Autumn/Winter collection. Custom design on request.',
      'Junior Star – chaussons enfant. Tige triple épaisseur (coton / coton+polyester), talon renforcé, semelle anatomique (EVA + cuir naturel), semelle TR cousue.\nCouleurs : Rose 1 · Rose 2 · Lilas · Marine · Bleu clair 1 · Bleu clair 2 · Gris.\nTailles : 18–30 · Collection automne/hiver. Design personnalisé sur demande.',
      'Junior Star – pantofole bambini. Tomaia a tre strati (cotone / cotone+poliestere), tallone rinforzato, soletta anatomica (EVA + pelle naturale), suola TR cucita.\nColori: Rosa 1 · Rosa 2 · Lilla · Blu scuro · Azzurro 1 · Azzurro 2 · Grigio.\nTaglie: 18–30 · Collezione autunno/inverno. Design personalizzato su richiesta.'
    ),
    sizes: KIDS_SIZES,
  },
  // Junior Star Model 3 (001-3-002) — nije u Fingo Katalog PPTX, uklonjen iz shopa.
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

  files = files.filter((f) => !exclude.has(stemOf(f).toLowerCase()));

  const extras = m.extraDir
    ? listImages(m.extraDir).filter(
        (f) =>
          !files.includes(f) && !exclude.has(stemOf(f).toLowerCase())
      )
    : [];

  const heroKey = m.heroStem?.toLowerCase();
  const pickHero = (list: string[]) => {
    if (!heroKey) return -1;
    return list.findIndex((f) => stemOf(f).toLowerCase() === heroKey);
  };

  // Hero may live in folder or PPTX extras; remaining extras stay right after hero.
  const folderHeroIdx = pickHero(files);
  const extraHeroIdx = pickHero(extras);
  if (folderHeroIdx >= 0) {
    const [hero] = files.splice(folderHeroIdx, 1);
    files.unshift(hero);
    files.splice(1, 0, ...extras);
  } else if (extraHeroIdx >= 0) {
    const [hero] = extras.splice(extraHeroIdx, 1);
    files.unshift(hero, ...extras);
  } else if (extras.length) {
    if (files.length) files.splice(1, 0, ...extras);
    else files = extras;
  }

  if (!files.length) {
    console.warn(`SKIP empty: ${m.brand} ${m.code} (${m.folder})`);
    return null;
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
