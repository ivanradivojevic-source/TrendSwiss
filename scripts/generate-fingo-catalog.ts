/**
 * TrendSwiss – FINGO Spezialkatalog (kompakt, 2–3 Seiten).
 * Cover + one Junior Star product page (hero Nr.16 Rosa 1) + imprint.
 * Former per-colour heroes become the small gallery with colour captions.
 * Usage: npx tsx scripts/generate-fingo-catalog.ts
 */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outDir = join(root, 'catalog');
const srcDir = join(outDir, 'fingo-source');
const imgDir = join(srcDir, '_img');
const year = new Date().getFullYear();

const IMG_MAX_PX = 1100;
const JPEG_QUALITY = 80;

const UNIVERSAL_DE =
  'Das Obermaterial ist dreilagig aus Cotton + Cotton + Polyester. Die Modelle sind mit verstärkter Ferse, anatomischer Einlegesohle aus EVA-Schaum und Naturleder sowie auf genähter TR-Laufsohle gefertigt.';

const SIZES_DE = 'Grössen 18–30';
const SEASON_DE = 'Kollektion Herbst / Winter';

type ImgRow = { nr: number; file: string; stem: string };

/** Former dominant (hero) image per colour — used as compact gallery. */
const COLOR_HEROES: { nr: number; nameDe: string }[] = [
  { nr: 16, nameDe: 'Rosa 1' },
  { nr: 17, nameDe: 'Rosa 2' },
  { nr: 37, nameDe: 'Lila' },
  { nr: 5, nameDe: 'Dunkelblau' },
  { nr: 24, nameDe: 'Hellblau1' },
  { nr: 22, nameDe: 'Hellblau2' },
  { nr: 6, nameDe: 'Grau' },
];

const JUNIOR_STAR_CODE = '001-3-001';
const COMPACT_HERO_NR = 16; // Rosa 1
const COLORS_LINE_DE = COLOR_HEROES.map((c) => c.nameDe).join(' · ');

/** Extra rotation after EXIF (degrees, clockwise positive). */
const ROTATE_CW_DEG: Record<number, number> = {
  // 90° counter-clockwise
  19: -90,
  // 180°
  33: 180,
  // 90° clockwise
  11: 90,
  2: 90,
  30: 90,
};

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cachedImgPath(absPath: string, rotateCwDeg = 0): string {
  const key = createHash('sha1')
    .update(`${absPath}|r${rotateCwDeg}`)
    .digest('hex')
    .slice(0, 16);
  return join(imgDir, `${key}-${IMG_MAX_PX}q${JPEG_QUALITY}.jpg`);
}

function loadNumberMap(): Map<number, ImgRow> {
  const mapPath = join(srcDir, 'image-numbers.json');
  if (!existsSync(mapPath)) {
    throw new Error(`Missing ${mapPath}`);
  }
  const rows = JSON.parse(readFileSync(mapPath, 'utf8')) as {
    nr: number;
    file: string;
    stem: string;
  }[];
  const map = new Map<number, ImgRow>();
  for (const r of rows) {
    const rotateCwDeg = ROTATE_CW_DEG[r.nr] || 0;
    const cached = cachedImgPath(r.file, rotateCwDeg);
    if (existsSync(r.file)) {
      map.set(r.nr, { nr: r.nr, file: r.file, stem: r.stem });
    } else if (existsSync(cached)) {
      // Original folder gone — reuse already-compressed catalog image
      map.set(r.nr, { nr: r.nr, file: cached, stem: r.stem });
      imgMap.set(cached, `./fingo-source/_img/${cached.split(/[/\\]/).pop()}`);
    } else {
      console.warn(`Missing file for Nr. ${r.nr}: ${r.file}`);
    }
  }
  return map;
}

const imgMap = new Map<string, string>();

async function compressOne(
  absPath: string,
  opts: { isLogo?: boolean; rotateCwDeg?: number } = {}
): Promise<void> {
  const { isLogo = false, rotateCwDeg = 0 } = opts;
  // Already a catalog _img asset (fallback when originals are gone)
  const norm = absPath.replace(/\\/g, '/');
  if (!isLogo && norm.includes('/fingo-source/_img/') && /\.jpe?g$/i.test(norm)) {
    const fileName = absPath.split(/[/\\]/).pop()!;
    imgMap.set(absPath, `./fingo-source/_img/${fileName}`);
    return;
  }
  const key = createHash('sha1')
    .update(`${absPath}|r${rotateCwDeg}`)
    .digest('hex')
    .slice(0, 16);
  const fileName = isLogo ? 'logo-cover.png' : `${key}-${IMG_MAX_PX}q${JPEG_QUALITY}.jpg`;
  const out = join(imgDir, fileName);
  if (!existsSync(out)) {
    try {
      if (isLogo) {
        await sharp(absPath).flatten({ background: '#ffffff' }).png().toFile(out);
      } else {
        // First apply EXIF orientation, then optional catalog rotation
        let pipeline = sharp(absPath).rotate();
        if (rotateCwDeg) pipeline = pipeline.rotate(rotateCwDeg);
        await pipeline
          .resize(IMG_MAX_PX, IMG_MAX_PX, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
          .toFile(out);
      }
    } catch (e) {
      console.warn('compress fail', absPath, e);
      return;
    }
  }
  imgMap.set(absPath, `./fingo-source/_img/${fileName}`);
}

async function compressAll(
  files: { path: string; rotateCwDeg?: number }[]
): Promise<void> {
  mkdirSync(imgDir, { recursive: true });
  const logo = join(root, 'public', 'logo-icon.png');
  const list: { path: string; isLogo?: boolean; rotateCwDeg?: number }[] = [];
  if (existsSync(logo)) list.push({ path: logo, isLogo: true });
  for (const f of files) list.push(f);
  console.log(`Slike: ${list.length}`);
  let i = 0;
  const workers = Array.from({ length: 8 }, async () => {
    while (i < list.length) {
      const item = list[i++];
      await compressOne(item.path, {
        isLogo: !!item.isLogo,
        rotateCwDeg: item.rotateCwDeg || 0,
      });
    }
  });
  await Promise.all(workers);
}

function localSrc(abs: string): string {
  return imgMap.get(abs) || abs;
}

function resolveNrs(map: Map<number, ImgRow>, nrs: number[]): ImgRow[] {
  const out: ImgRow[] = [];
  for (const n of nrs) {
    const row = map.get(n);
    if (!row) {
      console.warn(`Nr. ${n} not in image-numbers.json`);
      continue;
    }
    out.push(row);
  }
  return out;
}

function renderCompactProduct(map: Map<number, ImgRow>): string {
  const hero = map.get(COMPACT_HERO_NR);
  if (!hero) return '';

  const gallery = COLOR_HEROES.filter((c) => c.nr !== COMPACT_HERO_NR);
  // 3 + 3 for six remaining colour heroes
  const rows: { nr: number; nameDe: string }[][] = [];
  for (let i = 0; i < gallery.length; i += 3) rows.push(gallery.slice(i, i + 3));

  const rowsHtml = rows
    .map((row) => {
      const figs = row
        .map((c) => {
          const img = map.get(c.nr);
          if (!img) return '';
          return `<figure class="small-fig">
          <img src="${esc(localSrc(img.file))}" alt="${esc(c.nameDe)}" />
          <figcaption class="color-cap">${esc(c.nameDe)}</figcaption>
        </figure>`;
        })
        .join('');
      return `<div class="small-row">${figs}</div>`;
    })
    .join('');

  return `<article class="spread first">
    <header class="chapter-banner">
      <h1>Junior Star</h1>
      <p>${SIZES_DE} · ${SEASON_DE} · FINGO</p>
    </header>
    <header class="spread-head">
      <p class="art-code">${JUNIOR_STAR_CODE}</p>
      <h2>Junior Star</h2>
      <p>${SIZES_DE} · ${SEASON_DE}</p>
      <p class="colors-line"><strong>Farben:</strong> ${esc(COLORS_LINE_DE)}</p>
    </header>
    <figure class="hero-fig">
      <img src="${esc(localSrc(hero.file))}" alt="Rosa 1" />
      <figcaption class="hero-cap">Rosa 1</figcaption>
    </figure>
    <div class="small-rows">${rowsHtml}</div>
  </article>`;
}

function buildHtml(map: Map<number, ImgRow>): string {
  const logoAbs = join(root, 'public', 'logo-icon.png');
  const logo = localSrc(logoAbs);
  const productPage = renderCompactProduct(map);

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<title>TrendSwiss – FINGO Spezialkatalog ${year}</title>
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
    background: linear-gradient(180deg, #fff 0%, #fdf2f4 55%, #fff 100%);
  }
  .cover-top { text-align: center; }
  .cover .logo-wrap {
    display: inline-block;
    background: #ffffff;
    padding: 6mm 10mm 4mm;
    border-radius: 4mm;
  }
  .cover img.logo { height: 44mm; width: auto; display: block; }
  .cover-title {
    margin: 8mm 0 2mm;
    font-size: 28pt;
    font-weight: 800;
    letter-spacing: -0.03em;
  }
  .swiss { color: #dc2626; }
  .sub { font-size: 14pt; font-weight: 600; color: #b91c1c; }
  .cover .tag { margin-top: 5mm; color: #525252; max-width: 160mm; margin-left: auto; margin-right: auto; }
  .bar { height: 4px; background: #1f2937; margin: 7mm 0; }
  .bar.red { background: #dc2626; height: 3px; }
  .cover-contact { font-size: 11pt; color: #404040; }
  .cover-contact strong { color: #171717; }
  .universal {
    margin: 7mm auto 0;
    max-width: 170mm;
    text-align: left;
    padding: 4.5mm 5.5mm;
    background: #fff;
    border: 1px solid #e5e5e5;
    border-left: 4px solid #dc2626;
    font-size: 10.5pt;
    color: #262626;
  }
  .universal h2 { margin: 0 0 2mm; font-size: 11pt; color: #991b1b; }
  .universal p { margin: 0; }
  .facts {
    margin: 4mm auto 0;
    max-width: 170mm;
    text-align: center;
    font-size: 11pt;
    font-weight: 650;
    color: #1f2937;
  }
  .chapter-banner {
    background: #1f2937;
    color: #fff;
    margin: 0 0 2mm;
    padding: 3mm 4mm;
  }
  .chapter-banner h1 { margin: 0; font-size: 14pt; }
  .chapter-banner p { margin: 1mm 0 0; font-size: 9pt; color: #d4d4d4; }

  .spread {
    display: block;
    padding: 0 0 2mm;
    break-before: page;
    page-break-before: always;
    break-inside: auto;
    page-break-inside: auto;
  }
  .spread.first {
    break-before: auto;
    page-break-before: auto;
  }
  .spread-head {
    margin: 0 0 2mm;
    padding: 2mm 3.5mm;
    background: #f3f4f6;
    border-left: 4px solid #1f2937;
  }
  .spread-head .art-code {
    margin: 0 0 1mm;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 13pt;
    font-weight: 800;
    color: #b91c1c;
    letter-spacing: 0.02em;
  }
  .spread-head h2 { margin: 0; font-size: 12pt; color: #1f2937; }
  .spread-head p { margin: 0.6mm 0 0; color: #525252; font-size: 8.5pt; }
  .spread-head .colors-line {
    margin-top: 1.5mm;
    color: #1f2937;
    font-size: 9.5pt;
    font-weight: 500;
    line-height: 1.35;
  }

  .hero-fig { margin: 0 0 1.5mm; width: 100%; }
  .hero-cap, .color-cap {
    margin: 1mm 0 0;
    text-align: center;
    font-size: 10pt;
    font-weight: 700;
    color: #1f2937;
  }
  .color-cap { font-size: 8.5pt; font-weight: 650; }
  .hero-fig img {
    width: 100%;
    height: 126.5mm;
    object-fit: contain;
    object-position: center;
    display: block;
    background: #fafafa;
    border: 1px solid #e5e5e5;
    border-radius: 3px;
  }

  .small-rows { display: flex; flex-direction: column; gap: 2mm; margin-top: 1.5mm; width: 100%; }
  .small-row {
    display: flex;
    flex-wrap: nowrap;
    gap: 2.5mm;
    justify-content: stretch;
    width: 100%;
  }
  .small-fig {
    margin: 0;
    flex: 1 1 0;
    min-width: 0;
    width: 0; /* equal thirds of full row */
  }
  .small-fig img {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    object-fit: cover;
    display: block;
    border-radius: 3px;
    background: #f5f5f5;
    border: 1px solid #e5e5e5;
  }
  .badge {
    display: inline-block; margin: 0 1.5mm 1.5mm 0; padding: 0.8mm 2.2mm;
    border-radius: 999px; background: #fef2f2; color: #991b1b; font-size: 8pt; font-weight: 650;
  }
  .note {
    margin-top: 8mm; padding: 4mm; background: #fff7ed; border: 1px solid #fed7aa; font-size: 9.5pt;
  }
  .imprint {
    page-break-before: always;
    break-before: page;
    min-height: 230mm;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(180deg, #fff 0%, #fdf2f4 50%, #fff 100%);
  }
  .imprint-inner { text-align: center; padding: 10mm 8mm; }
  .imprint .logo-wrap {
    display: inline-block;
    background: #ffffff;
    padding: 6mm 10mm 4mm;
    border-radius: 4mm;
  }
  .imprint img.logo { height: 44mm; width: auto; display: block; }
  .imprint .cover-title { margin-top: 8mm; }
  .imprint .bar { margin-left: auto; margin-right: auto; max-width: 80mm; }
  .imprint .cover-contact { text-align: center; }
  .imprint .tagline {
    margin-top: 6mm;
    font-size: 11pt;
    font-weight: 650;
    color: #b91c1c;
  }
  .imprint .facts {
    margin-top: 4mm;
    font-size: 11pt;
    font-weight: 650;
    color: #1f2937;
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
      <p class="sub">FINGO Spezialkatalog ${year}</p>
      <div class="bar"></div>
      <div class="universal">
        <h2>Produktbeschreibung</h2>
        <p>${esc(UNIVERSAL_DE)}</p>
      </div>
      <p class="facts">${esc(SIZES_DE)} · ${esc(SEASON_DE)}</p>
    </div>
    <div>
      <div class="bar red"></div>
      <div class="cover-contact">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50 · 5200 Brugg · Schweiz</p>
        <p>Tel: +41 77 231 41 29 · E-Mail: info@trendswiss.ch</p>
        <p>www.trendswiss.ch</p>
      </div>
      <p class="note">Vorab-Katalog zur Orientierung. Preise und Online-Bestellung folgen. Abbildungen können vom Lieferzustand abweichen.</p>
    </div>
  </section>

  <section class="chapter" id="junior-star">
    ${productPage}
  </section>

  <section class="imprint" id="kontakt">
    <div class="imprint-inner">
      <div class="logo-wrap">
        <img class="logo" src="${esc(logo)}" alt="TrendSwiss"/>
      </div>
      <p class="cover-title">Trend<span class="swiss">Swiss</span></p>
      <p class="sub">Ihr Partner für FINGO in der Schweiz</p>
      <div class="bar"></div>
      <div class="cover-contact">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50</p>
        <p>5200 Brugg · Schweiz</p>
        <p>Tel: +41 77 231 41 29</p>
        <p>E-Mail: info@trendswiss.ch</p>
        <p>Web: www.trendswiss.ch</p>
      </div>
      <div class="bar red"></div>
      <p class="facts">${SIZES_DE} · ${SEASON_DE}</p>
      <p class="tagline">TrendSwiss GmbH – Schritt für Schritt mehr Wohlbefinden.</p>
    </div>
  </section>
</body>
</html>`;
}

async function main() {
  const map = loadNumberMap();
  const needed = new Set(COLOR_HEROES.map((c) => c.nr));
  const files = [...needed]
    .map((n) => {
      const row = map.get(n);
      if (!row) return null;
      return { path: row.file, rotateCwDeg: ROTATE_CW_DEG[n] || 0, nr: n };
    })
    .filter((f): f is { path: string; rotateCwDeg: number; nr: number } => !!f);

  console.log(
    `FINGO kompakt: hero Nr.${COMPACT_HERO_NR} Rosa 1 + ${COLOR_HEROES.length - 1} Farben, files: ${files.length}`
  );

  await compressAll(files);
  const html = buildHtml(map);
  const htmlPath = join(outDir, `TrendSwiss-FINGO-Spezialkatalog-${year}.html`);
  const pdfPath = join(outDir, `TrendSwiss-FINGO-Spezialkatalog-${year}.pdf`);
  writeFileSync(htmlPath, `\uFEFF${html}`, 'utf8');
  console.log(`HTML → ${htmlPath}`);

  const logoFooterPath = join(imgDir, 'logo-cover.png');
  let logoDataUri = '';
  if (existsSync(logoFooterPath)) {
    logoDataUri = `data:image/png;base64,${readFileSync(logoFooterPath).toString('base64')}`;
  }

  const footerTemplate = `<div style="width:100%;padding:0 11mm;box-sizing:border-box;font-family:Segoe UI,Calibri,Arial,sans-serif;color:#404040;border-top:1px solid #d4d4d4;padding-top:2.5mm;display:flex;align-items:center;justify-content:space-between;gap:4mm;font-size:7.5pt;line-height:1.35;">
  <div style="display:flex;align-items:center;gap:3mm;min-width:0;flex:1;">
    ${logoDataUri ? `<img src="${logoDataUri}" style="height:9mm;width:auto;display:block;background:#fff;" />` : ''}
    <div style="min-width:0;">
      <div style="font-weight:700;color:#171717;font-size:8pt;">Trend<span style="color:#dc2626">Swiss</span> GmbH · FINGO</div>
      <div>Bodenackerstrasse 50 · 5200 Brugg · ${SIZES_DE} · ${SEASON_DE}</div>
      <div>Tel +41 77 231 41 29 · info@trendswiss.ch · www.trendswiss.ch</div>
    </div>
  </div>
  <div style="flex-shrink:0;color:#737373;font-size:8pt;white-space:nowrap;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>
</div>`;

  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load', timeout: 180_000 });
  await page.evaluate(async () => {
    const imgs = Array.from(document.images);
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.addEventListener('load', () => resolve(), { once: true });
              img.addEventListener('error', () => resolve(), { once: true });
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
    tagged: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate,
    margin: { top: '12mm', right: '11mm', bottom: '20mm', left: '11mm' },
  });
  await browser.close();
  console.log(`PDF  → ${pdfPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
