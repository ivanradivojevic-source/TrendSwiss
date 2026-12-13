/**
 * TrendSwiss – DIVSS Spezialkatalog
 * Same layout principles as ON/FINGO. Texts minimal for now.
 * Usage: npx tsx scripts/generate-divss-catalog.ts
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outDir = join(root, 'catalog');
const divssRoot = join(outDir, 'DIVSS');
const srcDir = join(outDir, 'divss-source');
const imgDir = join(srcDir, '_img');
const year = new Date().getFullYear();

const IMG_MAX_PX = 1100;
const JPEG_QUALITY = 80;

const CONCEPT_DE_TITLE = 'Ihr Angebot mit DIVSS';
const CONCEPT_DE = [
  'DIVSS fertigt für Kundinnen und Kunden in der Schweiz Modelle aus hochwertigen natürlichen und veganen Materialien – ganz nach Ihren Wünschen.',
  'Sie wählen ein Modell und lassen es unter Ihrem eigenen Namen produzieren – oder erhalten ein Produkt unter dem Namen DIVSS, individuell nach Ihren Vorgaben.',
].join(' ');

const UNIVERSAL_DE = CONCEPT_DE;

const SPEC_TITLE_DE = 'Deklaration & Spezifikation';
const SPEC_INTRO_DE =
  'Kurzüberblick zu Material, Fertigung und Markenoptionen für DIVSS in der Schweiz.';
const SPEC_POINTS_DE: { title: string; text: string }[] = [
  {
    title: 'Materialien',
    text: 'Hochwertige natürliche und vegane Qualitäten – u. a. Merino-Wolle und PET-Filz – je nach Modell und Kundenwunsch.',
  },
  {
    title: 'Private Label',
    text: 'Modell wählen und unter Ihrem eigenen Namen produzieren lassen – oder als DIVSS-Produkt nach Ihren Vorgaben.',
  },
  {
    title: 'Fertigung',
    text: 'Individuelle Ausarbeitung für Kundinnen und Kunden in der Schweiz, mit Fokus auf Komfort und langlebige Verarbeitung.',
  },
  {
    title: 'Grössen',
    text: 'Kinder 19–30 · Frauen 36–41 · Männer 40/41–46/47 (je nach Modell).',
  },
];

/** Impressionen stems preferred on the declaration page (small figs + text). */
const SPEC_IMAGE_STEMS = [
  'e824cb67-8952-40b2-95ff-cec43da0d4bb', // Hangtag vegan
  '05193b15-0b5d-4aa6-a593-72d928970b15', // Kollektion flyer
  '3f388572-582e-4173-8f3c-9e4fe767ae18', // Neue Kollektion banner
  'cfec58da-b8ea-49a2-b004-f731dbd452c4',
];

const SIZES_DE =
  'Kinder 19–30 · Frauen 36–41 · Männer 40/41–46/47';
const MEN_SIZES_DE = 'Grössen 40/41, 42, 43, 44, 45, 46/47';
const WOMEN_SIZES_DE = 'Grössen 36–41';
const KIDS_SIZES_DE = 'Grössen 19–30';

type Audience = 'Kinder' | 'Frauen' | 'Männer' | 'Unisex';

type BlockDef = {
  code: string;
  /** Relative to catalog/DIVSS */
  folder: string;
  heroStem?: string;
  /** Resolve heroStem from this folder instead of `folder` */
  heroFolder?: string;
  excludeNrs?: number[];
  smallRows?: number[][];
  detailBoost?: 'md' | 'lg' | 'even4';
  heroBoost?: 'lg';
  /** Hero left (narrower), smalls stacked vertically on the right */
  layout?: 'side-stack';
};

type ModelDef = {
  code: string;
  nameDe: string;
  audience: Audience;
  sizesHint: string;
  blurbDe?: string;
  colorsDe?: string;
  /** Single-folder model (converted to one block) */
  folder?: string;
  heroStem?: string;
  heroFolder?: string;
  excludeNrs?: number[];
  smallRows?: number[][];
  detailBoost?: 'md' | 'lg' | 'even4';
  heroBoost?: 'lg';
  /** Multi-code category: stacked blocks, one page/category */
  blocks?: BlockDef[];
};

/**
 * Codes: 003 (DIVSS) · gender (1 Männer / 2 Frauen / 3 Kinder / 4 Unisex) · model
 */
const MODELS: ModelDef[] = [
  {
    code: '003-3-001',
    nameDe: 'Kinderpantoffeln',
    audience: 'Kinder',
    folder: 'Model1 Dečije patofne',
    sizesHint: KIDS_SIZES_DE,
    detailBoost: 'even4',
    heroStem: 'fd3049b6-d9e4-4ef7-a970-0c52fc8cc418', // Nr.39
    heroBoost: 'lg',
    excludeNrs: [3, 5],
    smallRows: [
      [8, 1, 4],
      [6, 7, 10],
      [2, 9, 11],
    ],
  },
  {
    code: '003-2-001',
    nameDe: 'Damenclogs',
    audience: 'Frauen',
    sizesHint: WOMEN_SIZES_DE,
    blocks: [
      {
        code: '003-2-001', // was 003-2-003
        folder: 'Klompe Model 3',
        heroStem: '185d617a-2116-42c8-8e3b-63cbca5a82e4', // Nr.17
        layout: 'side-stack',
        smallRows: [[16], [18]],
      },
      {
        code: '003-2-002',
        folder: 'Klompe Model2',
        heroStem: 'bdf32bf3-a3af-4ed5-b96e-3bf23ce04e04', // Nr.13
        layout: 'side-stack',
        smallRows: [[14], [15]],
      },
      {
        code: '003-2-003', // was 003-2-001
        folder: 'Klompe Model1',
        heroStem: '6206bd10-cff2-4b27-90ce-bae32b72707d', // Nr.40
        layout: 'side-stack',
        smallRows: [[12]], // 12 to the right of 40
      },
    ],
  },
  {
    code: '003-2-004',
    nameDe: 'Damenhausschuhe / Damensandalen',
    audience: 'Frauen',
    sizesHint: WOMEN_SIZES_DE,
    blocks: [
      {
        code: '003-2-004', // was 003-2-005
        folder: 'Sandale zenske',
        heroStem: '1c29a5a1-caf8-4f43-bb72-f047ab38e83b', // Nr.20
      },
      {
        code: '003-2-005', // was 003-2-004
        folder: 'Papuce zenske',
        heroStem: '356b747e-2613-4c38-ae16-015c903bcb79', // Nr.19
      },
    ],
  },
  {
    code: '003-1-001',
    nameDe: 'Herrenhausschuhe',
    audience: 'Männer',
    folder: 'Papuce muske1',
    sizesHint: MEN_SIZES_DE,
    detailBoost: 'even4',
    heroStem: '3126fd7f-634c-4b8f-80bb-ec58f121532a', // Nr.23
    blurbDe: 'Hausschuhe aus natürlicher Wolle für Herren.',
    colorsDe: 'Grau · Anthrazit',
  },
  {
    code: '003-1-002',
    nameDe: 'Herrenhausschuhe',
    audience: 'Männer',
    folder: 'Papuce muske2',
    sizesHint: MEN_SIZES_DE,
    heroStem: 'e5548309-8251-49e5-9506-850c0ce075e4', // Nr.49
    detailBoost: 'lg',
  },
  {
    code: '003-4-001',
    nameDe: 'Unisex rot',
    audience: 'Unisex',
    folder: 'Unisex swiss flag/Model crveni',
    sizesHint: 'Unisex',
    heroStem: 'dcec6215-6cef-42a7-ab71-a3c2aba1ef26', // Nr.54
    excludeNrs: [55, 52], // 52 used as hero on 003-4-002
    heroBoost: 'lg',
  },
  {
    code: '003-4-002',
    nameDe: 'Unisex grau-rot',
    audience: 'Unisex',
    folder: 'Unisex swiss flag/model sivo crveni',
    sizesHint: 'Unisex',
    detailBoost: 'even4',
    heroStem: '89c7c1f1-09a2-4641-a45d-8e5429b8668c', // Nr.52
    heroFolder: 'Unisex swiss flag/Model crveni',
    heroBoost: 'lg',
    excludeNrs: [60],
    blurbDe:
      'Unikate von DIVSS: Herrenhausschuhe aus historischen Schweizer Armeedecken. Jede Decke und jedes Paar ist einzigartig – ein Stück Schweizer Geschichte für Zuhause.',
  },
];

type NumberedImg = { nr: number; path: string };
type Density = 'few' | 'mid' | 'dense';

type SpreadBlock = {
  code: string;
  hero: NumberedImg;
  smallRows: NumberedImg[][];
  density: Density;
  detailBoost?: 'md' | 'lg' | 'even4';
  heroBoost?: 'lg';
  layout?: 'side-stack';
};

type Spread = {
  code: string;
  nameDe: string;
  audience: Audience;
  sizesHint: string;
  blurbDe?: string;
  colorsDe?: string;
  blocks: SpreadBlock[];
};

function chapterSizesLine(audience: Audience): string {
  if (audience === 'Frauen') return WOMEN_SIZES_DE;
  if (audience === 'Männer') return MEN_SIZES_DE;
  if (audience === 'Kinder') return KIDS_SIZES_DE;
  return 'Unisex';
}

function densityFor(detailCount: number): Density {
  if (detailCount >= 11) return 'dense';
  if (detailCount >= 7) return 'mid';
  return 'few';
}

function packSmallRows(
  small: NumberedImg[],
  fixedRows: number[][] | undefined,
  perRowDefault: number
): NumberedImg[][] {
  const byNr = new Map(small.map((img) => [img.nr, img]));
  const used = new Set<number>();
  const rows: NumberedImg[][] = [];

  for (const row of fixedRows || []) {
    const figs = row
      .map((n) => byNr.get(n))
      .filter((img): img is NumberedImg => !!img);
    for (const f of figs) used.add(f.nr);
    if (figs.length) rows.push(figs);
  }

  const rest = small.filter((img) => !used.has(img.nr)).sort((a, b) => a.nr - b.nr);
  for (let i = 0; i < rest.length; i += perRowDefault) {
    rows.push(rest.slice(i, i + perRowDefault));
  }
  return rows;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function listImages(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!/\.(jpe?g|png|webp)$/i.test(name)) continue;
    if (name.startsWith('_')) continue; // backups / working files
    if (/\s\(\d+\)\./.test(name)) continue;
    const stem = name.replace(/\.(jpe?g|png|webp)$/i, '').toLowerCase();
    if (seen.has(stem)) continue;
    seen.add(stem);
    out.push(join(dir, name));
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function modelBlocks(m: ModelDef): BlockDef[] {
  if (m.blocks?.length) return m.blocks;
  if (!m.folder) return [];
  return [
    {
      code: m.code,
      folder: m.folder,
      heroStem: m.heroStem,
      heroFolder: m.heroFolder,
      excludeNrs: m.excludeNrs,
      smallRows: m.smallRows,
      detailBoost: m.detailBoost,
      heroBoost: m.heroBoost,
    },
  ];
}

/** Stems already used by nested model folders (avoid double-counting root). */
function collectNestedStems(): Set<string> {
  const stems = new Set<string>();
  for (const m of MODELS) {
    for (const b of modelBlocks(m)) {
      if (b.folder === '.') continue;
      for (const p of listImages(join(divssRoot, b.folder))) {
        stems.add(stemOf(p).toLowerCase());
      }
    }
  }
  return stems;
}

function stemOf(p: string): string {
  return (p.split(/[/\\]/).pop() || '').replace(/\.(jpe?g|png|webp)$/i, '');
}

async function pickHero(
  files: string[],
  preferStem?: string
): Promise<{ hero: string; small: string[] }> {
  if (!files.length) return { hero: '', small: [] };
  if (preferStem) {
    const hit = files.find((f) => stemOf(f).toLowerCase() === preferStem.toLowerCase());
    if (hit) return { hero: hit, small: files.filter((f) => f !== hit) };
  }
  let best = files[0];
  let bestScore = -1;
  for (const f of files) {
    try {
      const m = await sharp(f).metadata();
      const w = m.width || 1;
      const h = m.height || 1;
      const score = w * h * (w >= h ? 1.25 : 1);
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    } catch {
      /* skip */
    }
  }
  return { hero: best, small: files.filter((f) => f !== best) };
}

function loadStableNrByStem(): Map<string, number> {
  const map = new Map<string, number>();
  const p = join(srcDir, 'image-numbers.json');
  if (!existsSync(p)) return map;
  try {
    const data = JSON.parse(readFileSync(p, 'utf8')) as {
      images?: { nr: number; file: string }[];
    };
    for (const img of data.images || []) {
      const stem = img.file.replace(/\.(jpe?g|png|webp)$/i, '').toLowerCase();
      map.set(stem, img.nr);
    }
  } catch {
    /* ignore */
  }
  return map;
}

async function buildSpreads(): Promise<{
  spreads: Spread[];
  imageIndex: { nr: number; file: string; code: string; role: string }[];
}> {
  const spreads: Spread[] = [];
  const imageIndex: { nr: number; file: string; code: string; role: string }[] = [];
  const stable = loadStableNrByStem();
  let nextNr = Math.max(0, ...stable.values()) + 1;
  const nestedStems = collectNestedStems();

  const assignNr = (path: string): number => {
    const stem = stemOf(path).toLowerCase();
    const existing = stable.get(stem);
    if (existing != null) return existing;
    const n = nextNr++;
    stable.set(stem, n);
    return n;
  };

  for (const m of MODELS) {
    const blocksIn = modelBlocks(m);
    if (!blocksIn.length) {
      console.warn('No blocks for', m.code);
      continue;
    }
    const built: SpreadBlock[] = [];
    for (const b of blocksIn) {
      const dir = b.folder === '.' ? divssRoot : join(divssRoot, b.folder);
      let files = listImages(dir);
      if (b.folder === '.') {
        files = files.filter((p) => !nestedStems.has(stemOf(p).toLowerCase()));
      }

      let heroPath = '';
      if (b.heroStem && b.heroFolder) {
        const heroDir = join(divssRoot, b.heroFolder);
        const hit = listImages(heroDir).find(
          (f) => stemOf(f).toLowerCase() === b.heroStem!.toLowerCase()
        );
        if (hit) heroPath = hit;
      }

      if (heroPath) {
        // Hero from another folder — keep all local folder images as details
        const exclude = new Set(b.excludeNrs || []);
        const heroNr = assignNr(heroPath);
        const heroImg: NumberedImg = { nr: heroNr, path: heroPath };
        imageIndex.push({
          nr: heroImg.nr,
          file: heroPath.split(/[/\\]/).pop() || heroPath,
          code: b.code,
          role: 'hero',
        });
        const smallImgs: NumberedImg[] = [];
        for (const path of files) {
          const nr = assignNr(path);
          const img = { nr, path };
          if (exclude.has(img.nr)) {
            imageIndex.push({
              nr: img.nr,
              file: path.split(/[/\\]/).pop() || path,
              code: b.code,
              role: 'excluded',
            });
            continue;
          }
          imageIndex.push({
            nr: img.nr,
            file: path.split(/[/\\]/).pop() || path,
            code: b.code,
            role: 'detail',
          });
          smallImgs.push(img);
        }
        smallImgs.sort((a, b2) => a.nr - b2.nr);
        const density = densityFor(smallImgs.length);
        const perRow =
          b.detailBoost === 'lg'
            ? 3
            : b.detailBoost === 'md'
              ? 4
              : density === 'dense'
                ? 6
                : density === 'mid'
                  ? 5
                  : 4;
        built.push({
          code: b.code,
          hero: heroImg,
          smallRows: packSmallRows(smallImgs, b.smallRows, perRow),
          density,
          detailBoost: b.detailBoost,
          heroBoost: b.heroBoost,
          layout: b.layout,
        });
        console.log(
          `${b.code} ${m.nameDe}: Nr.${heroImg.nr} hero (from ${b.heroFolder}) + ${smallImgs.length} details (${b.folder})`
        );
        continue;
      }

      if (!files.length) {
        console.warn('Empty folder:', b.folder);
        continue;
      }
      const { hero, small } = await pickHero(files, b.heroStem);
      const exclude = new Set(b.excludeNrs || []);
      const heroNr = assignNr(hero);
      const heroImg: NumberedImg = { nr: heroNr, path: hero };
      imageIndex.push({
        nr: heroImg.nr,
        file: hero.split(/[/\\]/).pop() || hero,
        code: b.code,
        role: 'hero',
      });
      const smallImgs: NumberedImg[] = [];
      for (const path of small) {
        const nr = assignNr(path);
        const img = { nr, path };
        if (exclude.has(img.nr)) {
          imageIndex.push({
            nr: img.nr,
            file: path.split(/[/\\]/).pop() || path,
            code: b.code,
            role: 'excluded',
          });
          continue;
        }
        imageIndex.push({
          nr: img.nr,
          file: path.split(/[/\\]/).pop() || path,
          code: b.code,
          role: 'detail',
        });
        smallImgs.push(img);
      }
      smallImgs.sort((a, b2) => a.nr - b2.nr);
      const density = densityFor(smallImgs.length);
      const perRow =
        b.detailBoost === 'lg'
          ? 3
          : b.detailBoost === 'md'
            ? 4
            : density === 'dense'
              ? 6
              : density === 'mid'
                ? 5
                : 4;
      built.push({
        code: b.code,
        hero: heroImg,
        smallRows: packSmallRows(smallImgs, b.smallRows, perRow),
        density,
        detailBoost: b.detailBoost,
        heroBoost: b.heroBoost,
        layout: b.layout,
      });
      console.log(
        `${b.code} ${m.nameDe}: Nr.${heroImg.nr} hero + ${smallImgs.length} details (${b.folder})`
      );
    }
    if (!built.length) continue;
    spreads.push({
      code: m.code,
      nameDe: m.nameDe,
      audience: m.audience,
      sizesHint: m.sizesHint,
      blurbDe: m.blurbDe,
      colorsDe: m.colorsDe,
      blocks: built,
    });
  }
  imageIndex.sort((a, b) => a.nr - b.nr);
  return { spreads, imageIndex };
}

const imgMap = new Map<string, string>();

async function compressOne(
  absPath: string,
  opts: { isLogo?: boolean } = {}
): Promise<void> {
  const { isLogo = false } = opts;
  const key = createHash('sha1').update(absPath).digest('hex').slice(0, 16);
  const fileName = isLogo ? 'logo-cover.png' : `${key}-${IMG_MAX_PX}q${JPEG_QUALITY}.jpg`;
  const out = join(imgDir, fileName);
  if (!existsSync(out)) {
    try {
      if (isLogo) {
        await sharp(absPath).flatten({ background: '#ffffff' }).png().toFile(out);
      } else {
        await sharp(absPath)
          .rotate()
          .resize(IMG_MAX_PX, IMG_MAX_PX, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
          .toFile(out);
      }
    } catch (e) {
      console.warn('compress fail', absPath, e);
      return;
    }
  }
  imgMap.set(absPath, `./divss-source/_img/${fileName}`);
}

async function compressAll(paths: string[]): Promise<void> {
  mkdirSync(imgDir, { recursive: true });
  const logo = join(root, 'public', 'logo-icon.png');
  const list: { p: string; isLogo?: boolean }[] = [
    ...(existsSync(logo) ? [{ p: logo, isLogo: true }] : []),
    ...paths.map((p) => ({ p })),
  ];
  console.log(`Slike: ${list.length}`);
  let i = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (i < list.length) {
        const item = list[i++];
        await compressOne(item.p, { isLogo: !!item.isLogo });
      }
    })
  );
}

function localSrc(abs: string): string {
  return imgMap.get(abs) || abs;
}

function renderSmallRow(row: NumberedImg[], nameDe: string): string {
  const figs = row
    .map(
      (f) => `<figure class="small-fig">
      <img src="${esc(localSrc(f.path))}" alt="${esc(nameDe)}" />
    </figure>`
    )
    .join('');
  return `<div class="small-row">${figs}</div>`;
}

function renderBlock(block: SpreadBlock, nameDe: string): string {
  const [firstRow, ...restRows] = block.smallRows;
  const firstRowHtml = firstRow ? renderSmallRow(firstRow, nameDe) : '';
  const restHtml = restRows.map((row) => renderSmallRow(row, nameDe)).join('');
  const boostClass =
    block.detailBoost === 'lg'
      ? ' detail-lg'
      : block.detailBoost === 'md'
        ? ' detail-md'
        : block.detailBoost === 'even4'
          ? ' detail-even4'
          : '';
  const heroClass = block.heroBoost === 'lg' ? ' hero-lg' : '';
  const layoutClass = block.layout === 'side-stack' ? ' side-stack' : '';
  const kidsSmClass = block.code === '003-3-001' ? ' detail-kids-sm' : '';

  if (block.layout === 'side-stack') {
    const sideFigs = block.smallRows
      .flat()
      .map(
        (f) => `<figure class="side-fig">
        <img src="${esc(localSrc(f.path))}" alt="${esc(nameDe)}" />
      </figure>`
      )
      .join('');
    return `<div class="model-block density-${block.density}${boostClass}${heroClass}${layoutClass}">
      <p class="art-code">${esc(block.code)}</p>
      <div class="side-stack-row">
        <figure class="hero-fig">
          <img src="${esc(localSrc(block.hero.path))}" alt="${esc(block.code)} ${esc(nameDe)}" />
        </figure>
        <div class="side-stack-col">${sideFigs}</div>
      </div>
    </div>`;
  }

  return `<div class="model-block density-${block.density}${boostClass}${heroClass}${layoutClass}${kidsSmClass}">
      <p class="art-code">${esc(block.code)}</p>
      <div class="hero-start">
        <figure class="hero-fig">
          <img src="${esc(localSrc(block.hero.path))}" alt="${esc(block.code)} ${esc(nameDe)}" />
        </figure>
        ${firstRowHtml}
      </div>
      ${restHtml ? `<div class="small-rows">${restHtml}</div>` : ''}
    </div>`;
}

function renderSpread(s: Spread, first: boolean): string {
  const banner = `<header class="chapter-banner">
        <h1>${esc(s.audience)}</h1>
        <p>${esc(chapterSizesLine(s.audience))} · DIVSS</p>
      </header>`;
  const blocksHtml = s.blocks.map((b) => renderBlock(b, s.nameDe)).join('\n');

  return `<article class="spread${first ? ' first' : ''}">
    ${banner}
    <header class="spread-head">
      <h2>${esc(s.nameDe)}</h2>
      <p>${esc(s.audience)} · ${esc(s.sizesHint)} · DIVSS</p>
      ${s.colorsDe ? `<p class="colors-line"><strong>Farben:</strong> ${esc(s.colorsDe)}</p>` : ''}
      ${s.blurbDe ? `<p class="model-blurb">${esc(s.blurbDe)}</p>` : ''}
    </header>
    ${blocksHtml}
  </article>`;
}

function renderSpecPage(figs: NumberedImg[]): string {
  const points = SPEC_POINTS_DE.map(
    (p) => `<li><strong>${esc(p.title)}:</strong> ${esc(p.text)}</li>`
  ).join('');
  const images = figs
    .map(
      (f) => `<figure class="spec-fig">
      <img src="${esc(localSrc(f.path))}" alt="Spezifikation" />
    </figure>`
    )
    .join('');
  return `<section class="spec-page">
    <header class="chapter-banner">
      <h1>${esc(SPEC_TITLE_DE)}</h1>
      <p>Material · Private Label · Grössen · DIVSS</p>
    </header>
    <div class="spec-grid">
      <div class="spec-copy">
        <h2>${esc(CONCEPT_DE_TITLE)}</h2>
        <p class="spec-intro">${esc(SPEC_INTRO_DE)}</p>
        <p>${esc(CONCEPT_DE)}</p>
        <ul class="spec-list">${points}</ul>
        <p class="spec-note">Detailtexte und Preise folgen nach Absprache. Diese Seite dient der Orientierung für CH-Kunden.</p>
      </div>
      <div class="spec-images">${images}</div>
    </div>
  </section>`;
}

function buildHtml(spreads: Spread[], specFigs: NumberedImg[] = []): string {
  const logo = localSrc(join(root, 'public', 'logo-icon.png'));
  const body = spreads.map((s, i) => renderSpread(s, i === 0)).join('\n');
  const specHtml = renderSpecPage(specFigs);

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<title>TrendSwiss – DIVSS Kollektion ${year}</title>
<style>
  @page { size: A4; margin: 12mm 11mm 20mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: "Segoe UI", Calibri, Arial, sans-serif;
    color: #171717;
    background: #fff;
    font-size: 10.5pt;
    line-height: 1.4;
  }
  .cover {
    min-height: 250mm;
    padding: 16mm 8mm 10mm;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    page-break-after: always;
    background: linear-gradient(180deg, #fff 0%, #eef2ff 55%, #fff 100%);
  }
  .spec-page {
    page-break-after: always;
    padding: 1mm 0 4mm;
  }
  .spec-grid {
    display: grid;
    grid-template-columns: 1.15fr 0.85fr;
    gap: 5mm;
    align-items: start;
    margin-top: 2mm;
  }
  .spec-copy h2 {
    margin: 0 0 2mm;
    font-size: 13pt;
    color: #1e40af;
  }
  .spec-intro { margin: 0 0 3mm; color: #525252; font-size: 10pt; }
  .spec-copy p { margin: 0 0 3mm; }
  .spec-list {
    margin: 0 0 4mm;
    padding-left: 5mm;
  }
  .spec-list li { margin: 0 0 2.2mm; }
  .spec-note {
    margin: 0;
    padding: 3mm 3.5mm;
    background: #eff6ff;
    border: 1px solid #bfdbfe;
    font-size: 9pt;
    color: #1f2937;
  }
  .spec-images {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2.5mm;
  }
  .spec-fig { margin: 0; position: relative; }
  .spec-fig img {
    width: 100%;
    height: 52mm;
    object-fit: cover;
    display: block;
    border-radius: 3px;
    background: #f5f5f5;
    border: 1px solid #e5e5e5;
  }
  .cover-top { text-align: center; }
  .logo-wrap {
    display: inline-block; background: #fff;
    padding: 6mm 10mm 4mm; border-radius: 4mm;
  }
  img.logo { height: 44mm; width: auto; display: block; }
  .cover-title {
    margin: 8mm 0 2mm;
    font-size: 28pt;
    font-weight: 800;
    letter-spacing: -0.03em;
  }
  .swiss { color: #dc2626; }
  .sub { font-size: 14pt; font-weight: 700; color: #1e40af; }
  .bar { height: 4px; background: #1f2937; margin: 7mm 0; }
  .bar.accent { background: #2563eb; height: 3px; }
  .tag { margin-top: 5mm; color: #525252; max-width: 165mm; margin-left: auto; margin-right: auto; }
  .universal {
    margin: 7mm auto 0; max-width: 170mm; text-align: left;
    padding: 4.5mm 5.5mm; background: #fff;
    border: 1px solid #e5e5e5; border-left: 4px solid #2563eb; font-size: 10.5pt;
  }
  .universal h2 { margin: 0 0 2mm; font-size: 11pt; color: #1e40af; }
  .universal p { margin: 0; }
  .facts { margin-top: 4mm; font-weight: 650; }
  .cover-contact { font-size: 11pt; color: #404040; }
  .note {
    margin-top: 6mm; padding: 3.5mm 4mm;
    background: #eff6ff; border: 1px solid #bfdbfe; font-size: 9.5pt;
  }

  .chapter-banner {
    background: #1f2937; color: #fff;
    margin: 0 0 3mm; padding: 4mm 5mm;
  }
  .chapter-banner h1 { margin: 0; font-size: 16pt; }
  .chapter-banner p { margin: 1.5mm 0 0; font-size: 9.5pt; color: #d4d4d4; }

  .spread {
    display: block; padding: 1mm 0 3mm;
    break-before: page; page-break-before: always;
  }
  .spread.first { break-before: auto; page-break-before: auto; }

  .spread-head {
    margin: 0 0 1.5mm; padding: 2mm 3mm;
    background: #f3f4f6; border-left: 4px solid #2563eb;
  }
  .art-code {
    margin: 0 0 0.5mm;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 12pt; font-weight: 800; color: #1e40af;
  }
  .spread-head h2 { margin: 0; font-size: 12pt; color: #1f2937; }
  .spread-head p { margin: 0.5mm 0 0; color: #525252; font-size: 8.5pt; }
  .spread-head .colors-line { margin-top: 1mm; font-size: 9pt; color: #1f2937; }
  .spread-head .model-blurb {
    margin-top: 1.5mm;
    color: #374151;
    font-size: 9.5pt;
    font-weight: 550;
    max-width: 160mm;
  }
  .model-block {
    margin-top: 4mm;
    padding-top: 2mm;
    border-top: 1px solid #e5e5e5;
  }
  /* Side-stack stays intact. Large grids may split so a page is never left blank. */
  .model-block.side-stack {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  /* Stack blocks on same page when they fit; keep each block intact */
  .model-block + .model-block {
    break-before: auto;
    page-break-before: auto;
  }
  .model-block:first-of-type {
    margin-top: 1.5mm;
    padding-top: 0;
    border-top: none;
  }
  .model-block > .art-code { margin-bottom: 1.5mm; }
  .model-block .hero-start {
    break-inside: avoid;
    page-break-inside: avoid;
  }
  /* Hero left; 2 smalls stacked right — same size for 13 and 17 blocks */
  .model-block.side-stack .side-stack-row {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    gap: 3mm;
    width: 100%;
  }
  .model-block.side-stack .hero-fig {
    flex: 0 0 107mm;
    width: 107mm;
    height: 107mm; /* 52 + 3 + 52 */
    margin: 0;
  }
  .model-block.side-stack .hero-fig img {
    width: 107mm;
    height: 107mm;
    object-fit: contain;
    object-position: center;
  }
  .model-block.side-stack .side-stack-col {
    flex: 0 0 52mm;
    width: 52mm;
    display: flex;
    flex-direction: column;
    gap: 3mm;
  }
  .model-block.side-stack .side-fig {
    margin: 0;
    position: relative;
    width: 52mm;
    height: 52mm;
    flex: 0 0 52mm;
  }
  .model-block.side-stack .side-fig img {
    width: 52mm;
    height: 52mm;
    object-fit: cover;
    display: block;
    border-radius: 3px;
    background: #f5f5f5;
    border: 1px solid #e5e5e5;
  }
  /* One small (40+12): 40 same size as 13; 12 stays small to the right */
  .model-block.side-stack:has(.side-fig:only-child) .hero-fig,
  .model-block.side-stack:has(.side-fig:only-child) .hero-fig img {
    width: 107mm;
    height: 107mm;
    flex-basis: 107mm;
  }

  .hero-fig, .small-fig { position: relative; }
  .hero-fig { margin: 0 0 1.5mm; width: 100%; }
  .hero-fig img {
    width: 100%; height: 80mm; object-fit: contain; object-position: center;
    display: block; background: #fafafa; border: 1px solid #e5e5e5; border-radius: 3px;
  }
  .model-block.hero-lg .hero-fig img { height: 118mm; }
  .hero-start { break-inside: avoid; page-break-inside: avoid; }
  .small-rows {
    display: flex; flex-direction: column; gap: 1.8mm;
    margin-top: 1.8mm;
  }
  .hero-start .small-row { margin-top: 0; }
  .small-row { display: flex; flex-wrap: nowrap; gap: 2.2mm; }
  .small-fig { margin: 0; flex: 0 0 auto; }
  .small-fig img {
    object-fit: cover; display: block;
    border-radius: 3px; background: #f5f5f5; border: 1px solid #e5e5e5;
  }
  .density-few .small-fig { width: 44mm; }
  .density-few .small-fig img { width: 44mm; height: 44mm; }
  .density-mid .small-rows { gap: 1.5mm; }
  .density-mid .small-row { gap: 1.8mm; flex-wrap: wrap; }
  .density-mid .small-fig { width: 36mm; }
  .density-mid .small-fig img { width: 36mm; height: 36mm; }
  .density-dense .small-rows { gap: 1.3mm; }
  .density-dense .small-row { gap: 1.6mm; flex-wrap: wrap; }
  .density-dense .small-fig { width: 30mm; }
  .density-dense .small-fig img { width: 30mm; height: 30mm; }
  .model-block.detail-lg .small-rows { gap: 2mm; }
  .model-block.detail-lg .small-row { gap: 2.5mm; flex-wrap: nowrap; }
  .model-block.detail-lg .small-fig { width: 58mm; }
  .model-block.detail-lg .small-fig img { width: 58mm; height: 58mm; }
  .model-block.detail-md .hero-fig img { height: 70mm; }
  .model-block.detail-md .hero-start .small-row,
  .model-block.detail-md .small-rows .small-row {
    gap: 2.5mm; flex-wrap: nowrap; width: 100%;
  }
  .model-block.detail-md .small-rows { gap: 2.5mm; margin-top: 2.5mm; }
  .model-block.detail-md .small-fig {
    flex: 0 0 calc((100% - 7.5mm) / 4);
    width: calc((100% - 7.5mm) / 4);
    max-width: calc((100% - 7.5mm) / 4);
    overflow: hidden; border-radius: 3px;
  }
  .model-block.detail-md .small-fig img {
    width: 100%; height: auto; aspect-ratio: 1; object-fit: cover;
  }
  .model-block.detail-even4 .hero-start .small-row,
  .model-block.detail-even4 .small-rows .small-row {
    gap: 2.5mm; flex-wrap: nowrap; width: 100%;
  }
  .model-block.detail-even4 .small-rows { gap: 2.5mm; }
  .model-block.detail-even4 .small-fig {
    flex: 0 0 calc((100% - 7.5mm) / 4);
    width: calc((100% - 7.5mm) / 4);
    max-width: calc((100% - 7.5mm) / 4);
    overflow: hidden; border-radius: 3px;
  }
  .model-block.detail-even4 .small-fig img {
    width: 100%; height: auto; aspect-ratio: 1; object-fit: cover;
  }
  /* 003-3-001 only: midway between full even4 (~44mm) and 36mm */
  .model-block.detail-kids-sm .hero-start .small-row,
  .model-block.detail-kids-sm .small-rows .small-row {
    gap: 2.2mm; flex-wrap: nowrap; width: 100%;
  }
  .model-block.detail-kids-sm .small-rows { gap: 2.2mm; }
  .model-block.detail-kids-sm .small-fig {
    flex: 0 0 40mm;
    width: 40mm;
    max-width: 40mm;
    overflow: hidden; border-radius: 3px;
  }
  .model-block.detail-kids-sm .small-fig img {
    width: 40mm; height: 40mm; object-fit: cover;
  }

  .imprint {
    page-break-before: always; min-height: 220mm;
    display: flex; align-items: center; justify-content: center;
    background: linear-gradient(180deg, #fff 0%, #eef2ff 50%, #fff 100%);
  }
  .imprint-inner { text-align: center; padding: 10mm; }
  .imprint .logo-wrap {
    display: inline-block; background: #fff;
    padding: 6mm 10mm 4mm; border-radius: 4mm;
  }
  .imprint img.logo { height: 44mm; width: auto; display: block; }
  .imprint .cover-title { margin-top: 8mm; }
  .imprint .bar { margin-left: auto; margin-right: auto; max-width: 80mm; }
  .imprint .cover-contact { text-align: center; }
  .imprint .facts {
    margin-top: 6mm; font-size: 11pt; font-weight: 650; color: #1e40af;
  }
</style>
</head>
<body>
  <section class="cover">
    <div class="cover-top">
      <div class="logo-wrap">
        <img class="logo" src="${esc(logo)}" alt="TrendSwiss"/>
      </div>
      <p class="cover-title">Trend<span class="swiss">Swiss</span></p>
      <p class="sub">DIVSS Kollektion ${year}</p>
      <div class="bar"></div>
      <p class="tag">Kinderschuhe, Damenschuhe und Herrenschuhe – DIVSS Modelle für die Schweiz.</p>
      <div class="universal">
        <h2>${esc(CONCEPT_DE_TITLE)}</h2>
        <p>${esc(CONCEPT_DE)}</p>
      </div>
      <p class="facts">${esc(SIZES_DE)}</p>
    </div>
    <div>
      <div class="bar accent"></div>
      <div class="cover-contact">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50 · 5200 Brugg · Schweiz</p>
        <p>Tel: +41 77 231 41 29 · info@trendswiss.ch · www.trendswiss.ch</p>
      </div>
      <p class="note">Vorab-Katalog zur Orientierung. Private Label und DIVSS-Eigenmarke auf Anfrage.</p>
    </div>
  </section>

  ${specHtml}

  ${body}

  <section class="imprint">
    <div class="imprint-inner">
      <div class="logo-wrap">
        <img class="logo" src="${esc(logo)}" alt="TrendSwiss"/>
      </div>
      <p class="cover-title">Trend<span class="swiss">Swiss</span></p>
      <p class="sub">DIVSS Kollektion</p>
      <div class="bar"></div>
      <div class="universal" style="text-align:left;margin-top:6mm;">
        <h2>${esc(CONCEPT_DE_TITLE)}</h2>
        <p>${esc(CONCEPT_DE)}</p>
      </div>
      <div class="cover-contact" style="margin-top:8mm;">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50 · 5200 Brugg · Schweiz</p>
        <p>Tel: +41 77 231 41 29</p>
        <p>info@trendswiss.ch · www.trendswiss.ch</p>
      </div>
      <p class="facts">${esc(SIZES_DE)}</p>
    </div>
  </section>
</body>
</html>`;
}

async function main() {
  const { spreads, imageIndex } = await buildSpreads();
  if (!spreads.length) throw new Error('No DIVSS models found');

  mkdirSync(srcDir, { recursive: true });
  writeFileSync(
    join(srcDir, 'image-numbers.json'),
    JSON.stringify({ generated: new Date().toISOString(), images: imageIndex }, null, 2),
    'utf8'
  );
  console.log(`Image Nr. 1–${imageIndex.length} → divss-source/image-numbers.json`);

  const paths = new Set<string>();
  const allFigs: NumberedImg[] = [];
  for (const s of spreads) {
    for (const block of s.blocks) {
      paths.add(block.hero.path);
      allFigs.push(block.hero);
      for (const row of block.smallRows) {
        for (const f of row) {
          paths.add(f.path);
          allFigs.push(f);
        }
      }
    }
  }

  // Declaration-page images from DIVSS root (not a product model page)
  const nrByStem = loadStableNrByStem();
  let nextSpecNr = Math.max(0, ...[...nrByStem.values()], ...allFigs.map((f) => f.nr)) + 1;
  const specFigs: NumberedImg[] = [];
  for (const stem of SPEC_IMAGE_STEMS) {
    const hit = allFigs.find((f) => stemOf(f.path).toLowerCase() === stem.toLowerCase());
    if (hit) {
      specFigs.push(hit);
      continue;
    }
    const candidates = [`${stem}.jpg`, `${stem}.jpeg`, `${stem}.png`, `${stem}.webp`];
    const path = candidates.map((n) => join(divssRoot, n)).find((p) => existsSync(p));
    if (!path) continue;
    const existing = nrByStem.get(stem.toLowerCase());
    const nr = existing != null ? existing : nextSpecNr++;
    specFigs.push({ nr, path });
    paths.add(path);
  }

  await compressAll([...paths]);

  const html = buildHtml(spreads, specFigs);
  const htmlPath = join(outDir, `TrendSwiss-DIVSS-Kollektion-${year}.html`);
  const pdfPath = join(outDir, `TrendSwiss-DIVSS-Kollektion-${year}.pdf`);
  writeFileSync(htmlPath, `\uFEFF${html}`, 'utf8');
  console.log(`HTML → ${htmlPath}`);

  const logoFooter = join(imgDir, 'logo-cover.png');
  let logoDataUri = '';
  if (existsSync(logoFooter)) {
    logoDataUri = `data:image/png;base64,${readFileSync(logoFooter).toString('base64')}`;
  }

  const footerTemplate = `<div style="width:100%;padding:0 11mm;box-sizing:border-box;font-family:Segoe UI,Calibri,Arial,sans-serif;color:#404040;border-top:1px solid #d4d4d4;padding-top:2.5mm;display:flex;justify-content:space-between;font-size:7.5pt;">
  <div style="display:flex;align-items:center;gap:3mm;">
    ${logoDataUri ? `<img src="${logoDataUri}" style="height:8mm;background:#fff;" />` : ''}
    <div><strong>Trend<span style="color:#dc2626">Swiss</span> GmbH</strong> · DIVSS · ${SIZES_DE}</div>
  </div>
  <div><span class="pageNumber"></span> / <span class="totalPages"></span></div>
</div>`;

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load', timeout: 180_000 });
  await page.evaluate(async () => {
    await Promise.all(
      Array.from(document.images).map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((r) => {
              img.addEventListener('load', () => r(), { once: true });
              img.addEventListener('error', () => r(), { once: true });
            })
      )
    );
  });
  await page.pdf({
    path: pdfPath,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    outline: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate,
    margin: { top: '12mm', right: '11mm', bottom: '20mm', left: '11mm' },
  });
  await browser.close();
  console.log(`PDF  → ${pdfPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
