/**
 * TrendSwiss – ON SCHUHE VEGAN LINE
 * Models grouped like catalog/ON folders, German names.
 * Usage: npx tsx scripts/generate-on-catalog.ts
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outDir = join(root, 'catalog');
const onRoot = join(outDir, 'ON');
const srcDir = join(outDir, 'on-source');
const imgDir = join(srcDir, '_img');
const year = new Date().getFullYear();

const IMG_MAX_PX = 1100;
const JPEG_QUALITY = 80;

const UNIVERSAL_DE =
  'Vegan Line – vegane Materialien und PU-Laufsohle aus Polyurethan. Anatomische Passform für Alltag und Zuhause.';

const SIZES_DE =
  'Kinder 19–30 · Frauen 36–41 · Männer 40/41, 42, 43, 44, 45, 46/47';
const MEN_SIZES_DE = 'Grössen 40/41, 42, 43, 44, 45, 46/47';
const WOMEN_SIZES_DE = 'Grössen 36–41';
const KIDS_SIZES_DE = 'Grössen 19–30';

function chapterSizesLine(audience: Audience): string {
  if (audience === 'Frauen') return WOMEN_SIZES_DE;
  if (audience === 'Männer') return MEN_SIZES_DE;
  if (audience === 'Kinder') return KIDS_SIZES_DE;
  return 'Unisex';
}

type Audience = 'Kinder' | 'Frauen' | 'Männer' | 'Unisex';

type ModelDef = {
  code: string;
  nameDe: string;
  audience: Audience;
  folder: string;
  /** Prefer this stem as hero (optional). */
  heroStem?: string;
  sizesHint: string;
  /** Drop these Nr from the catalog page (still keep stable numbering). */
  excludeNrs?: number[];
  /** Explicit detail rows by Nr; leftover Nr packed in order after these. */
  smallRows?: number[][];
  /** md = page6 enlarge; lg = Clog Kids; even4 = equal 4-up no enlarge */
  detailBoost?: 'md' | 'lg' | 'even4';
};

/**
 * Codes: 002 (ON) · gender (1 Männer / 2 Frauen / 3 Kinder) · model 001…
 * Catalog order: Kinder first (Soft Kids hero), then Frauen, Unisex, Männer.
 */
const MODELS: ModelDef[] = [
  // 002-3 Kinder
  {
    code: '002-3-001',
    nameDe: 'Luna',
    audience: 'Kinder',
    folder: 'Decije Patofne ON',
    heroStem: 'ebc956a0-9c72-4d54-8c88-be78941623f0',
    sizesHint: 'Grössen 19–30',
    smallRows: [
      [2, 3, 4],
      [5, 6, 7],
    ],
  },
  {
    code: '002-3-002',
    nameDe: 'Nori',
    audience: 'Kinder',
    folder: 'Dečije papuče vuna',
    heroStem: 'f86c4593-6c4d-4f9b-8a9f-d26880183471', // Nr.13
    sizesHint: 'Grössen 19–30',
    smallRows: [
      [8, 9, 10],
      [11, 12],
    ],
  },
  {
    code: '002-3-003',
    nameDe: 'Pixi',
    audience: 'Kinder',
    folder: 'Klompe ON dečije',
    sizesHint: 'Grössen 19–30',
    detailBoost: 'lg',
    smallRows: [
      [15, 16, 17],
      [18, 19, 20],
      [21, 22, 23],
    ],
  },
  // 002-2 Frauen
  {
    code: '002-2-001',
    nameDe: 'Aurora',
    audience: 'Frauen',
    folder: 'Klompe On žensle model3',
    heroStem: '5c11d631-9392-443b-bcd7-406b189c5a90', // Nr.29
    sizesHint: 'Grössen 36–41',
    excludeNrs: [25, 28],
    // PAGE 6 ONLY — 4 per row, fill width, enlarged; Nr ascending
    detailBoost: 'md',
    smallRows: [
      [24, 26, 27, 30],
      [31, 32, 33],
    ],
  },
  {
    code: '002-2-002',
    nameDe: 'Mila',
    audience: 'Frauen',
    folder: 'Model1 Ženske Papuče vuna',
    heroStem: 'bd98619d-3dee-498d-a723-9c25c3c9f88b', // Nr.48
    sizesHint: 'Grössen 36–41',
    // pages 7+ — even 4-up, NOT enlarged (leave page 6 alone)
    excludeNrs: [34, 43, 49, 50],
    smallRows: [
      [47, 46, 51, 35],
      [36, 39, 38, 40],
      [44, 53, 37, 41],
      [42, 45, 52],
    ],
    detailBoost: 'even4',
  },
  {
    code: '002-2-003',
    nameDe: 'Vera',
    audience: 'Frauen',
    folder: 'Model2 Ženske papuče',
    heroStem: 'vera-rosa', // Rosa lifestyle crop — dominant
    sizesHint: 'Grössen 36–41',
    excludeNrs: [55, 58, 59], // 55 = leftover Pink that spilled alone to next page
    smallRows: [
      [54, 56, 57],
      [83, 86], // Grau · Dunkelblau (Rosa is hero)
    ],
  },
  {
    code: '002-2-004',
    nameDe: 'Nova',
    audience: 'Frauen',
    folder: 'Model3 ON papuče vuna ženske',
    heroStem: '68d1f8c4-f8bc-41e9-86f6-d1c18c455306', // Nr.62
    sizesHint: 'Grössen 36–41',
    // PAGE 10 — same enlarge style as page 6 (4 per row, fill width)
    detailBoost: 'md',
    smallRows: [
      [60, 61, 63, 64],
      [65, 66, 67, 68],
    ],
  },
  // 002-1 Männer (before Swiss Wool — swap former p12/p13)
  {
    code: '002-1-001',
    nameDe: 'Oskar',
    audience: 'Männer',
    folder: 'Model1 ON muske papuce vuna',
    sizesHint: MEN_SIZES_DE,
    excludeNrs: [82],
  },
];

type NumberedImg = { nr: number; path: string; labelDe: string };

type Density = 'few' | 'mid' | 'dense';

type Spread = {
  code: string;
  nameDe: string;
  audience: Audience;
  sizesHint: string;
  hero: NumberedImg;
  smallRows: NumberedImg[][];
  density: Density;
  detailBoost?: 'md' | 'lg' | 'even4';
  /** Farben: … or Modelle: … line under the header */
  variantsLine: string;
  variantsKind: 'Farben' | 'Modelle';
};

/**
 * Per-image caption (DE). Clog Kids 002-3-003 = Model1…Model9;
 * all other models = colour names (visual review).
 */
const LABEL_BY_NR: Record<number, string> = {
  // Soft Kids 002-3-001
  1: 'Übersicht',
  2: 'Lila',
  3: 'Rosa',
  4: 'Pink',
  5: 'Hellblau',
  6: 'Dunkelblau',
  7: 'Blau',
  // Kids 002-3-002
  8: 'Pink',
  9: 'Rosa',
  10: 'Hellblau',
  11: 'Rosa',
  12: 'Dunkelblau',
  13: 'Übersicht',
  // Clog Kids 002-3-003 — 9 Modelle (Nr.15–23); hero ≈ Model6
  14: 'Model6',
  15: 'Model1',
  16: 'Model2',
  17: 'Model3',
  18: 'Model4',
  19: 'Model5',
  20: 'Model6',
  21: 'Model7',
  22: 'Model8',
  23: 'Model9',
  // Clog Lady 002-2-001
  24: 'Schwarz',
  26: 'Braun',
  27: 'Grau',
  29: 'Rosa',
  30: 'Oliv',
  31: 'Dunkelblau',
  32: 'Weiss',
  33: 'Schwarz',
  // Lady I 002-2-002
  35: 'Schwarz',
  36: 'Weiss',
  37: 'Hellblau',
  38: 'Mint',
  39: 'Weiss',
  40: 'Bordeaux',
  41: 'Grau',
  42: 'Blaugrau',
  44: 'Bordeaux',
  45: 'Rosa',
  46: 'Dunkelblau',
  47: 'Dunkelblau',
  48: 'Übersicht',
  51: 'Dunkelblau',
  52: 'Braun',
  53: 'Bordeaux',
  // Lady II / Vera 002-2-003
  54: 'Pink',
  55: 'Pink',
  56: 'Pink',
  57: 'Pink',
  58: 'Pink',
  59: 'Pink',
  83: 'Grau',
  86: 'Dunkelblau',
  87: 'Rosa',
  // Lady III 002-2-004
  60: 'Grau',
  61: 'Schwarz',
  62: 'Braun',
  63: 'Bordeaux',
  64: 'Grau',
  65: 'Dunkelblau',
  66: 'Anthrazit',
  67: 'Pink',
  68: 'Grau',
  // Swiss 002-2-005
  69: 'Übersicht',
  70: 'Übersicht',
  71: 'Rot',
  72: 'Braun',
  73: 'Grau',
  74: 'Bordeaux',
  75: 'Rosa',
  76: 'Braun',
  // Men 002-1-001
  77: 'Braun',
  78: 'Grau',
  79: 'Braun',
  80: 'Blaugrau',
  81: 'Anthrazit',
  82: 'Anthrazit',
};

function labelFor(nr: number, path?: string): string {
  if (path) {
    const s = stemOf(path).toLowerCase();
    if (s === 'vera-rosa') return 'Rosa';
    if (s === 'vera-dunkelblau') return 'Dunkelblau';
    if (s === 'vera-grau') return 'Grau';
  }
  return LABEL_BY_NR[nr] || `Nr.${nr}`;
}

function uniqueVariantLabels(imgs: NumberedImg[], kind: 'Farben' | 'Modelle'): string {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const img of imgs) {
    const lab = img.labelDe;
    if (!lab || lab === 'Übersicht') continue;
    // Collage captions may list several colours: "Rosa · Teget"
    for (const part of lab.split(/\s*·\s*/).map((s) => s.trim()).filter(Boolean)) {
      if (seen.has(part)) continue;
      seen.add(part);
      ordered.push(part);
    }
  }
  if (kind === 'Modelle') {
    // Prefer Model1…Model9 order
    ordered.sort((a, b) => {
      const na = Number((a.match(/^Model(\d+)$/) || [])[1] || 0);
      const nb = Number((b.match(/^Model(\d+)$/) || [])[1] || 0);
      return na - nb || a.localeCompare(b);
    });
  }
  return ordered.join(' · ');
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
    if (name.startsWith('_')) continue; // working/source files
    if (/\s\(\d+\)\./.test(name)) continue;
    const stem = name.replace(/\.(jpe?g|png|webp)$/i, '').toLowerCase();
    if (seen.has(stem)) continue;
    seen.add(stem);
    out.push(join(dir, name));
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function stemOf(p: string): string {
  return (p.split(/[/\\]/).pop() || '').replace(/\.(jpe?g|png|webp)$/i, '');
}

async function pickHero(files: string[], preferStem?: string): Promise<{ hero: string; small: string[] }> {
  if (!files.length) return { hero: '', small: [] };
  if (preferStem) {
    const hit = files.find((f) => stemOf(f).toLowerCase() === preferStem.toLowerCase());
    if (hit) {
      return { hero: hit, small: files.filter((f) => f !== hit) };
    }
  }
  // Prefer landscape / larger pixel count as hero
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

async function buildSpreads(): Promise<{ spreads: Spread[]; imageIndex: { nr: number; file: string; code: string; role: string }[] }> {
  const spreads: Spread[] = [];
  const imageIndex: { nr: number; file: string; code: string; role: string }[] = [];
  const stable = loadStableNrByStem();
  let nextNr = Math.max(0, ...stable.values()) + 1;

  const assignNr = (path: string): number => {
    const stem = stemOf(path).toLowerCase();
    const existing = stable.get(stem);
    if (existing != null) return existing;
    const n = nextNr++;
    stable.set(stem, n);
    return n;
  };

  for (const m of MODELS) {
    const dir = join(onRoot, m.folder);
    const files = listImages(dir);
    if (!files.length) {
      console.warn('Empty folder:', m.folder);
      continue;
    }
    const { hero, small } = await pickHero(files, m.heroStem);
    const exclude = new Set(m.excludeNrs || []);
    const heroNr = assignNr(hero);
    const heroImg: NumberedImg = {
      nr: heroNr,
      path: hero,
      labelDe: labelFor(heroNr, hero),
    };
    imageIndex.push({
      nr: heroImg.nr,
      file: hero.split(/[/\\]/).pop() || hero,
      code: m.code,
      role: 'hero',
    });
    const smallImgs: NumberedImg[] = [];
    for (const path of small) {
      const nr = assignNr(path);
      const img: NumberedImg = { nr, path, labelDe: labelFor(nr, path) };
      if (exclude.has(img.nr)) {
        imageIndex.push({
          nr: img.nr,
          file: path.split(/[/\\]/).pop() || path,
          code: m.code,
          role: 'excluded',
        });
        continue;
      }
      imageIndex.push({
        nr: img.nr,
        file: path.split(/[/\\]/).pop() || path,
        code: m.code,
        role: 'detail',
      });
      smallImgs.push(img);
    }
    smallImgs.sort((a, b) => a.nr - b.nr);
    const density = densityFor(smallImgs.length);
    const perRow =
      m.detailBoost === 'lg' ? 3 : m.detailBoost === 'md' ? 4 : density === 'dense' ? 6 : density === 'mid' ? 5 : 4;
    const smallRows = packSmallRows(smallImgs, m.smallRows, perRow);
    const variantsKind: 'Farben' | 'Modelle' =
      m.code === '002-3-003' ? 'Modelle' : 'Farben';
    const variantsLine = uniqueVariantLabels([heroImg, ...smallImgs], variantsKind);
    spreads.push({
      code: m.code,
      nameDe: m.nameDe,
      audience: m.audience,
      sizesHint: m.sizesHint,
      hero: heroImg,
      smallRows,
      density,
      detailBoost: m.detailBoost,
      variantsLine,
      variantsKind,
    });
    console.log(
      `${m.code} ${m.nameDe}: Nr.${heroImg.nr} hero + ${smallImgs.length} details (${m.folder})` +
        (exclude.size ? ` · exclude ${[...exclude].join(',')}` : '')
    );
  }
  imageIndex.sort((a, b) => a.nr - b.nr);
  return { spreads, imageIndex };
}

const imgMap = new Map<string, string>();
/** Product-focused square crops (trim bg + attention cover) for dense detail pages */
const imgFocusMap = new Map<string, string>();

async function compressOne(
  absPath: string,
  opts: { isLogo?: boolean; focus?: boolean } = {}
): Promise<void> {
  const { isLogo = false, focus = false } = opts;
  // Include mtime so replaced crop files bust the JPEG cache
  let stamp = absPath;
  try {
    stamp += `|${statSync(absPath).mtimeMs}`;
  } catch {
    /* path may be missing briefly */
  }
  const key = createHash('sha1')
    .update(`${stamp}|${focus ? 'focus' : 'full'}`)
    .digest('hex')
    .slice(0, 16);
  const fileName = isLogo
    ? 'logo-cover.png'
    : `${key}-${focus ? 'focus-' : ''}${IMG_MAX_PX}q${JPEG_QUALITY}.jpg`;
  const out = join(imgDir, fileName);
  if (!existsSync(out)) {
    try {
      if (isLogo) {
        await sharp(absPath).flatten({ background: '#ffffff' }).png().toFile(out);
      } else if (focus) {
        // Trim light studio bg, then square cover on the product (attention)
        let pipeline = sharp(absPath).rotate();
        try {
          pipeline = pipeline.trim({ threshold: 28 });
        } catch {
          /* trim optional */
        }
        await pipeline
          .resize(IMG_MAX_PX, IMG_MAX_PX, {
            fit: 'cover',
            position: sharp.strategy.attention,
          })
          .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
          .toFile(out);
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
  const rel = `./on-source/_img/${fileName}`;
  if (focus) imgFocusMap.set(absPath, rel);
  else imgMap.set(absPath, rel);
}

async function compressAll(
  paths: string[],
  focusPaths: string[] = []
): Promise<void> {
  mkdirSync(imgDir, { recursive: true });
  const logo = join(root, 'public', 'logo-icon.png');
  const list: { p: string; isLogo?: boolean; focus?: boolean }[] = [
    ...(existsSync(logo) ? [{ p: logo, isLogo: true }] : []),
    ...paths.map((p) => ({ p, focus: false })),
    ...focusPaths.map((p) => ({ p, focus: true })),
  ];
  console.log(`Slike: ${list.length} (focus crops: ${focusPaths.length})`);
  let i = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (i < list.length) {
        const item = list[i++];
        await compressOne(item.p, { isLogo: !!item.isLogo, focus: !!item.focus });
      }
    })
  );
}

function localSrc(abs: string, focus = false): string {
  if (focus) return imgFocusMap.get(abs) || imgMap.get(abs) || abs;
  return imgMap.get(abs) || abs;
}

/** Wide lifestyle crops must not go through square object-fit:cover (cuts shoes). */
function isWideLifestyleCrop(path: string): boolean {
  const s = stemOf(path).toLowerCase();
  return s === 'vera-rosa' || s === 'vera-dunkelblau';
}

function renderSmallRow(row: NumberedImg[], nameDe: string, focus = false): string {
  const figs = row
    .map((f) => {
      const cap =
        f.labelDe && f.labelDe !== 'Übersicht'
          ? `<figcaption class="color-cap">${esc(f.labelDe)}</figcaption>`
          : '';
      const wide = isWideLifestyleCrop(f.path);
      // Never apply focus/attention cover to carefully framed lifestyle crops
      const src = localSrc(f.path, wide ? false : focus);
      return `<figure class="small-fig${wide ? ' wide-crop' : ''}">
      <img src="${esc(src)}" alt="${esc(f.labelDe)} ${esc(nameDe)}" />
      ${cap}
    </figure>`;
    })
    .join('');
  return `<div class="small-row">${figs}</div>`;
}

function renderSpread(s: Spread, first: boolean): string {
  /**
   * RULE: first detail row always starts directly under the hero on the same
   * page. Later rows may overflow to the next page — never leave the hero alone
   * with all smalls pushed to a new sheet.
   */
  const useFocus = s.detailBoost === 'md';
  const [firstRow, ...restRows] = s.smallRows;
  const firstRowHtml = firstRow ? renderSmallRow(firstRow, s.nameDe, useFocus) : '';
  const restHtml = restRows.map((row) => renderSmallRow(row, s.nameDe, useFocus)).join('');

  // Dark top banner on every product page (same style as page 2 / Kinder)
  const banner = `<header class="chapter-banner">
        <h1>${esc(s.audience)}</h1>
        <p>${esc(chapterSizesLine(s.audience))} · Vegan · PU-Sohle · ON</p>
      </header>`;

  const boostClass =
    s.detailBoost === 'lg'
      ? ' detail-lg'
      : s.detailBoost === 'md'
        ? ' detail-md'
        : s.detailBoost === 'even4'
          ? ' detail-even4'
          : '';
  return `<article class="spread${first ? ' first' : ''} density-${s.density}${boostClass}">
    ${banner}
    <header class="spread-head">
      <p class="art-code">${esc(s.code)}</p>
      <h2>${esc(s.nameDe)}</h2>
      <p>${esc(s.audience)} · ${esc(s.sizesHint)} · VEGAN LINE</p>
      ${
        s.variantsLine
          ? `<p class="colors-line"><strong>${s.variantsKind}:</strong> ${esc(s.variantsLine)}</p>`
          : ''
      }
    </header>
    <div class="hero-start">
      <figure class="hero-fig">
        <img src="${esc(localSrc(s.hero.path))}" alt="${esc(s.hero.labelDe)} ${esc(s.code)} ${esc(s.nameDe)}" />
        ${
          s.hero.labelDe && s.hero.labelDe !== 'Übersicht'
            ? `<figcaption class="hero-cap">${esc(s.hero.labelDe)}</figcaption>`
            : ''
        }
      </figure>
      ${firstRowHtml}
    </div>
    ${restHtml ? `<div class="small-rows">${restHtml}</div>` : ''}
  </article>`;
}

function buildHtml(spreads: Spread[]): string {
  const logo = localSrc(join(root, 'public', 'logo-icon.png'));

  const body = spreads.map((s, i) => renderSpread(s, i === 0)).join('\n');

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<title>TrendSwiss – ON SCHUHE VEGAN LINE ${year}</title>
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
    background: linear-gradient(180deg, #fff 0%, #f0f7f4 55%, #fff 100%);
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
  .sub { font-size: 14pt; font-weight: 700; color: #166534; }
  .bar { height: 4px; background: #1f2937; margin: 7mm 0; }
  .bar.green { background: #16a34a; height: 3px; }
  .tag { margin-top: 5mm; color: #525252; max-width: 165mm; margin-left: auto; margin-right: auto; }
  .universal {
    margin: 7mm auto 0; max-width: 170mm; text-align: left;
    padding: 4.5mm 5.5mm; background: #fff;
    border: 1px solid #e5e5e5; border-left: 4px solid #16a34a; font-size: 10.5pt;
  }
  .universal h2 { margin: 0 0 2mm; font-size: 11pt; color: #166534; }
  .universal p { margin: 0; }
  .facts { margin-top: 4mm; font-weight: 650; }
  .cover-contact { font-size: 11pt; color: #404040; }
  .note {
    margin-top: 6mm; padding: 3.5mm 4mm;
    background: #f0fdf4; border: 1px solid #bbf7d0; font-size: 9.5pt;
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
    background: #f3f4f6; border-left: 4px solid #16a34a;
  }
  .art-code {
    margin: 0 0 0.5mm;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 12pt; font-weight: 800; color: #166534;
  }
  .spread-head h2 { margin: 0; font-size: 12pt; color: #1f2937; }
  .spread-head p { margin: 0.5mm 0 0; color: #525252; font-size: 8.5pt; }
  .spread-head .colors-line {
    margin-top: 1.5mm;
    color: #1f2937;
    font-size: 9pt;
    font-weight: 500;
    line-height: 1.35;
  }

  .hero-cap, .color-cap {
    margin: 1mm 0 0;
    text-align: center;
    font-size: 9pt;
    font-weight: 700;
    color: #1f2937;
  }
  .color-cap { font-size: 8pt; font-weight: 650; }
  /* All heroes same size */
  .hero-fig { margin: 0 0 1.5mm; width: 100%; }
  .hero-fig img {
    width: 100%; height: 76mm; object-fit: contain; object-position: center;
    display: block; background: #fafafa; border: 1px solid #e5e5e5; border-radius: 3px;
  }
  /* RULE: hero + first small row stay together; later rows may overflow */
  .hero-start {
    break-inside: avoid; page-break-inside: avoid;
  }
  .small-rows {
    display: flex; flex-direction: column; gap: 1.8mm;
    margin-top: 1.8mm;
  }
  .hero-start .small-row { margin-top: 0; }
  .small-row {
    display: flex; flex-wrap: nowrap; gap: 2.2mm;
  }
  .small-fig { margin: 0; flex: 0 0 auto; }
  .small-fig img {
    object-fit: cover; display: block;
    border-radius: 3px; background: #f5f5f5; border: 1px solid #e5e5e5;
  }
  /* Lifestyle crop (Vera Dunkelblau): same height as row, width fits image only */
  .small-fig.wide-crop { width: 60mm; }
  .small-fig.wide-crop img {
    width: 60mm; height: 44mm;
    object-fit: contain; object-position: center;
    background: #ece2d4;
  }
  /* ≤6 details */
  .density-few .small-fig { width: 44mm; }
  .density-few .small-fig img { width: 44mm; height: 44mm; }
  .density-few .small-fig.wide-crop { width: 60mm; }
  .density-few .small-fig.wide-crop img { width: 60mm; height: 44mm; }
  /* 7–10 details */
  .density-mid .small-rows { gap: 1.5mm; }
  .density-mid .small-row { gap: 1.8mm; flex-wrap: wrap; }
  .density-mid .small-fig { width: 36mm; }
  .density-mid .small-fig img { width: 36mm; height: 36mm; }
  /* 11+ details — still larger than before, packed tighter */
  .density-dense .small-rows { gap: 1.3mm; }
  .density-dense .small-row { gap: 1.6mm; flex-wrap: wrap; }
  .density-dense .small-fig { width: 30mm; }
  .density-dense .small-fig img { width: 30mm; height: 30mm; }
  .density-dense .chapter-banner { margin-bottom: 2mm; padding: 3mm 4mm; }
  .density-dense .chapter-banner h1 { font-size: 14pt; }
  /* Page 4 Clog Kids — bigger details (pattern) */
  .spread.detail-lg .small-rows { gap: 2mm; }
  .spread.detail-lg .small-row { gap: 2.5mm; flex-wrap: nowrap; }
  .spread.detail-lg .small-fig { width: 58mm; }
  .spread.detail-lg .small-fig img { width: 58mm; height: 58mm; }
  /* PAGE 6 = Clog Lady only: 4 large thumbs fill each row */
  .spread.detail-md .hero-fig img { height: 70mm; }
  .spread.detail-md .hero-start .small-row,
  .spread.detail-md .small-rows .small-row {
    gap: 2.5mm;
    flex-wrap: nowrap;
    width: 100%;
  }
  .spread.detail-md .small-rows { gap: 2.5mm; margin-top: 2.5mm; }
  .spread.detail-md .small-fig {
    flex: 0 0 calc((100% - 7.5mm) / 4);
    width: calc((100% - 7.5mm) / 4);
    max-width: calc((100% - 7.5mm) / 4);
    overflow: hidden;
    border-radius: 3px;
  }
  .spread.detail-md .small-fig img {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    object-fit: cover;
    object-position: center;
  }
  /* Pages 7+ Wool Lady I: even 4-up, normal size (not page-6 enlarge) */
  .spread.detail-even4 .hero-start .small-row,
  .spread.detail-even4 .small-rows .small-row {
    gap: 2.5mm;
    flex-wrap: nowrap;
    width: 100%;
  }
  .spread.detail-even4 .small-rows { gap: 2.5mm; }
  .spread.detail-even4 .small-fig {
    flex: 0 0 calc((100% - 7.5mm) / 4);
    width: calc((100% - 7.5mm) / 4);
    max-width: calc((100% - 7.5mm) / 4);
    overflow: hidden;
    border-radius: 3px;
  }
  .spread.detail-even4 .small-fig img {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    object-fit: cover;
  }

  .imprint {
    page-break-before: always; min-height: 220mm;
    display: flex; align-items: center; justify-content: center;
    background: linear-gradient(180deg, #fff 0%, #f0f7f4 50%, #fff 100%);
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
    margin-top: 6mm;
    font-size: 11pt;
    font-weight: 650;
    color: #166534;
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
      <p class="sub">ON SCHUHE VEGAN LINE ${year}</p>
      <div class="bar"></div>
      <p class="tag">Kinderschuhe, Damenschuhe und Herrenschuhe – vegane ON-Modelle für die Schweiz.</p>
      <div class="universal">
        <h2>Produktbeschreibung</h2>
        <p>${esc(UNIVERSAL_DE)}</p>
      </div>
      <p class="facts">${esc(SIZES_DE)}</p>
    </div>
    <div>
      <div class="bar green"></div>
      <div class="cover-contact">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50 · 5200 Brugg · Schweiz</p>
        <p>Tel: +41 77 231 41 29 · info@trendswiss.ch · www.trendswiss.ch</p>
      </div>
      <p class="note">Vorab-Katalog zur Orientierung. Preise und Online-Bestellung folgen.</p>
    </div>
  </section>

  ${body}

  <section class="imprint">
    <div class="imprint-inner">
      <div class="logo-wrap">
        <img class="logo" src="${esc(logo)}" alt="TrendSwiss"/>
      </div>
      <p class="cover-title">Trend<span class="swiss">Swiss</span></p>
      <p class="sub">ON SCHUHE VEGAN LINE</p>
      <div class="bar"></div>
      <div class="cover-contact">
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
  if (!spreads.length) throw new Error('No ON models found');

  mkdirSync(srcDir, { recursive: true });
  writeFileSync(
    join(srcDir, 'image-numbers.json'),
    JSON.stringify({ generated: new Date().toISOString(), images: imageIndex }, null, 2),
    'utf8'
  );
  console.log(`Image Nr. 1–${imageIndex.length} → on-source/image-numbers.json`);

  const paths = new Set<string>();
  const focusPaths = new Set<string>();
  for (const s of spreads) {
    paths.add(s.hero.path);
    for (const row of s.smallRows) {
      for (const f of row) {
        paths.add(f.path);
        if (s.detailBoost === 'md') focusPaths.add(f.path);
      }
    }
  }
  await compressAll([...paths], [...focusPaths]);

  const html = buildHtml(spreads);
  const htmlPath = join(outDir, `TrendSwiss-ON-VEGAN-LINE-${year}.html`);
  const pdfPath = join(outDir, `TrendSwiss-ON-VEGAN-LINE-${year}.pdf`);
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
    <div><strong>Trend<span style="color:#dc2626">Swiss</span> GmbH</strong> · ON SCHUHE VEGAN LINE · ${SIZES_DE}</div>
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
