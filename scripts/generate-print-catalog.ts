/**
 * Print catalog (HTML + PDF) from the live shop catalog.
 * Usage: npx tsx scripts/generate-print-catalog.ts
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

import { categories } from '../data/categories';
import { exploreCategories, type ExploreCategoryId } from '../data/explore-categories';
import { products, type Product, type LocalizedString } from '../data/products';
import { getExploreCategoriesForProduct, isUncategorizedProduct } from '../src/lib/exploreClassifier';
import { localizedColorDisplayName } from '../src/lib/productArticle';
import { productHasPrice } from '../src/lib/productPrice';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outDir = join(root, 'catalog');
const locale = 'de' as const;

const GENDER_ORDER = ['women', 'men', 'children'] as const;
const TYPE_ORDER: ExploreCategoryId[] = [
  'medicinske-klompe',
  'klompe',
  'sandale',
  'papuce',
  'sobne-papuce',
];

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isCleanText(s: string | undefined): s is string {
  return Boolean(s) && !s!.includes('\uFFFD');
}

function repairBrokenUtf8(s: string): string {
  return s
    .replace(/Lauffl\uFFFDche/g, 'Lauffläche')
    .replace(/M\uFFFDglichkeit/g, 'Möglichkeit')
    .replace(/enth\uFFFD?lt/g, 'enthält')
    .replace(/nat\uFFFDrlichem/g, 'natürlichem')
    .replace(/Fabriqu\uFFFD/g, 'Fabriqué')
    .replace(/mati\uFFFDriau/g, 'matériau')
    .replace(/polyur\uFFFDthane/g, 'polyuréthane')
    .replace(/ \uFFFD /g, ' – ')
    .replace(/\uFFFD/g, '');
}

function pickText(obj: LocalizedString | undefined, fallback = ''): string {
  if (!obj) return fallback;
  const order: Array<keyof LocalizedString> = [locale, 'en', 'de', 'fr', 'it'];
  for (const loc of order) {
    const v = obj[loc];
    if (!v) continue;
    if (isCleanText(v)) return v;
    const repaired = repairBrokenUtf8(v);
    if (isCleanText(repaired) && repaired.trim()) return repaired;
  }
  return repairBrokenUtf8(obj[locale] || obj.en || fallback);
}

const imgDir = join(outDir, '_img');
const IMG_MAX_PX = 720;
const JPEG_QUALITY = 70;
const imgMap = new Map<string, string>();

function localSrc(src: string): string {
  if (!src) return '';
  const mapped = imgMap.get(src);
  if (mapped) return mapped;
  if (src.startsWith('http://') || src.startsWith('https://')) return src;
  const rel = src.startsWith('/') ? src.slice(1) : src;
  return pathToFileURL(resolve(root, 'public', rel)).href;
}

function collectImageSrcs(): string[] {
  const set = new Set<string>();
  set.add('/logo-icon.png');
  for (const m of models) {
    for (const p of m.products) {
      if (p.image) set.add(p.image);
    }
  }
  return Array.from(set);
}

async function loadImageBuffer(src: string): Promise<Buffer | null> {
  try {
    if (src.startsWith('http://') || src.startsWith('https://')) {
      const res = await fetch(src, { redirect: 'follow' });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    }
    const rel = src.startsWith('/') ? src.slice(1) : src;
    const abs = resolve(root, 'public', rel);
    if (!existsSync(abs)) return null;
    return readFileSync(abs);
  } catch {
    return null;
  }
}

async function compressOne(src: string): Promise<void> {
  const isLogo = src === '/logo-icon.png' || src.endsWith('logo-icon.png');
  const key = createHash('sha1').update(src).digest('hex').slice(0, 16);
  const fileName = isLogo
    ? `logo-cover.png`
    : `${key}-${IMG_MAX_PX}q${JPEG_QUALITY}.jpg`;
  const out = join(imgDir, fileName);
  if (!existsSync(out)) {
    const buf = await loadImageBuffer(src);
    if (!buf) return;
    try {
      if (isLogo) {
        await sharp(buf)
          .flatten({ background: '#ffffff' })
          .png()
          .toFile(out);
      } else {
        await sharp(buf)
          .rotate()
          .resize(IMG_MAX_PX, IMG_MAX_PX, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
          .toFile(out);
      }
    } catch {
      return;
    }
  }
  imgMap.set(src, `./_img/${fileName}`);
}

async function compressAll(): Promise<void> {
  mkdirSync(imgDir, { recursive: true });
  const srcs = collectImageSrcs();
  console.log(`Slike: ${srcs.length} (kompresija max ${IMG_MAX_PX}px, q${JPEG_QUALITY})`);
  const n = 8;
  let i = 0;
  async function worker() {
    while (i < srcs.length) {
      const src = srcs[i++];
      await compressOne(src);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, srcs.length) }, () => worker()));
}

function genderLabel(id: string): string {
  return categories.find((c) => c.id === id)?.name[locale] ?? id;
}

function brandLabel(brand?: Product['brand']): string {
  if (brand === 'leon') return 'Leon';
  if (brand === 'milami') return 'Milami';
  if (brand === 'divss') return 'DIVSS';
  if (brand === 'on') return 'ON';
  if (brand === 'fingo') return 'FINGO';
  return 'Weitere';
}

function primaryType(tags: ExploreCategoryId[]): ExploreCategoryId | 'uncategorized' {
  for (const id of TYPE_ORDER) {
    if (tags.includes(id)) return id;
  }
  return 'uncategorized';
}

type ModelGroup = {
  key: string;
  products: Product[];
  tags: ExploreCategoryId[];
  uncategorized: boolean;
};

function groupModels(list: Product[]): ModelGroup[] {
  const map = new Map<string, Product[]>();
  for (const p of list) {
    const key = p.modelGroupId || p.articleNumber || p.id;
    const arr = map.get(key) ?? [];
    arr.push(p);
    map.set(key, arr);
  }
  return Array.from(map.entries()).map(([key, group]) => {
    const tags = Array.from(new Set(group.flatMap((p) => getExploreCategoriesForProduct(p))));
    return {
      key,
      products: group,
      tags,
      uncategorized: group.every(isUncategorizedProduct),
    };
  });
}

function sizesLine(p: Product): string {
  return p.sizes.map((s) => s.label[locale] || s.id).join(', ');
}

function colorCaption(p: Product): string {
  const full = isCleanText(p.name[locale]) ? p.name[locale] : pickText(p.name);
  const fromName = full.split(/\s*[–—]\s*/).slice(1).join(' – ').trim();
  if (fromName) return fromName;
  return localizedColorDisplayName(p, locale) || p.colorLabel || '';
}

function colorLine(group: Product[]): string {
  return Array.from(new Set(group.map(colorCaption).filter(Boolean))).join(' · ');
}

function specRows(p: Product): string {
  if (!p.specifications?.length) return '';
  const rows = p.specifications
    .map((row) => {
      const label = pickText(row.label);
      const value = pickText(row.value);
      if (!label && !value) return '';
      return `<tr><th>${esc(label)}</th><td>${esc(value)}</td></tr>`;
    })
    .filter(Boolean)
    .join('');
  return rows ? `<table class="specs">${rows}</table>` : '';
}

function gallery(group: Product[], alt: string): string {
  const seen = new Set<string>();
  const items: { src: string; caption: string }[] = [];
  for (const p of group) {
    if (!p.image || seen.has(p.image)) continue;
    seen.add(p.image);
    items.push({ src: p.image, caption: colorCaption(p) });
  }
  if (!items.length) return '';
  return `<div class="gallery">${items
    .map(
      (item) => `<figure>
        <img src="${esc(localSrc(item.src))}" alt="${esc(alt)}" />
        ${item.caption ? `<figcaption>${esc(item.caption)}</figcaption>` : ''}
      </figure>`
    )
    .join('')}</div>`;
}

function renderCard(group: ModelGroup): string {
  const p = group.products[0];
  const fullName = pickText(p.name);
  const name = fullName.split(/\s*[–—]\s*/)[0] || fullName;
  const desc = pickText(p.description);
  const article = p.articleNumber || null;
  const extraTags = group.tags
    .filter((id) => id !== primaryType(group.tags))
    .map((id) => exploreCategories.find((c) => c.id === id)?.label[locale] ?? id);
  const badges = [
    brandLabel(p.brand),
    genderLabel(p.category),
    ...extraTags,
  ]
    .filter(Boolean)
    .map((b) => `<span class="badge">${esc(b)}</span>`)
    .join('');

  return `<article class="card">
    <div class="meta">
      <div class="badges">${badges}</div>
      <h3>${esc(name)}</h3>
      ${article ? `<p class="sku">Art.-Nr. ${esc(article)}</p>` : ''}
      ${desc ? `<p class="desc">${esc(desc)}</p>` : ''}
      ${specRows(p)}
      ${sizesLine(p) ? `<p class="line"><strong>Grössen:</strong> ${esc(sizesLine(p))}</p>` : ''}
      ${colorLine(group.products) ? `<p class="line"><strong>Farben:</strong> ${esc(colorLine(group.products))}</p>` : ''}
    </div>
    ${gallery(group.products, name)}
  </article>`;
}

function sectionHtml(id: string, title: string, groups: ModelGroup[]): string {
  if (!groups.length) return '';
  const byGender = GENDER_ORDER.map((g) => ({
    g,
    items: groups.filter((x) => x.products[0].category === g),
  })).filter((x) => x.items.length);

  const body = byGender
    .map((block) => {
      const inner = block.items
        .sort((a, b) => {
          const ba = brandLabel(a.products[0].brand);
          const bb = brandLabel(b.products[0].brand);
          if (ba !== bb) return ba.localeCompare(bb, 'de');
          const na = a.products[0].name[locale];
          const nb = b.products[0].name[locale];
          return na.localeCompare(nb, 'de');
        })
        .map(renderCard)
        .join('\n');
      return `<h2 class="h-gender" id="${esc(`${id}-${block.g}`)}">${esc(genderLabel(block.g))}</h2>\n${inner}`;
    })
    .join('\n');

  return `<section class="chapter" id="${esc(id)}">
    <h1 class="h-chapter">${esc(title)}</h1>
    <p class="count">${groups.length} Modelle</p>
    ${body}
  </section>`;
}

const catalogProducts = products.filter(productHasPrice);
const models = groupModels(catalogProducts);

const novo = models.filter((m) => m.tags.includes('novo'));
const chapters: { id: string; title: string; groups: ModelGroup[] }[] = [
  {
    id: 'novo',
    title: exploreCategories.find((c) => c.id === 'novo')!.label[locale],
    groups: novo,
  },
  ...TYPE_ORDER.map((id) => ({
    id,
    title: exploreCategories.find((c) => c.id === id)!.label[locale],
    groups: models.filter((m) => primaryType(m.tags) === id),
  })),
  {
    id: 'uncategorized',
    title: 'Weitere Modelle',
    groups: models.filter((m) => primaryType(m.tags) === 'uncategorized'),
  },
];

const toc = chapters
  .filter((c) => c.groups.length)
  .map((c) => {
    const genderRows = GENDER_ORDER.map((g) => {
      const n = c.groups.filter((x) => x.products[0].category === g).length;
      if (!n) return '';
      return `<li class="toc-sub"><a href="#${esc(`${c.id}-${g}`)}">${esc(genderLabel(g))}</a> <span>${n}</span></li>`;
    }).join('');
    return `<li class="toc-main"><a href="#${esc(c.id)}">${esc(c.title)}</a> <span>${c.groups.length}</span></li>${genderRows}`;
  })
  .join('');

const year = new Date().getFullYear();

function buildHtml(): string {
  const chaptersHtml = chapters.map((c) => sectionHtml(c.id, c.title, c.groups)).join('\n');
  const logo = localSrc('/logo-icon.png');
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<title>TrendSwiss Produktkatalog ${year}</title>
<style>
  @page { size: A4; margin: 14mm 12mm 16mm; }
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
    padding: 18mm 8mm 10mm;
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
  .cover img.logo { height: 48mm; width: auto; display: block; }
  .cover .cover-title {
    margin: 10mm 0 2mm;
    font-size: 28pt;
    font-weight: 800;
    letter-spacing: -0.03em;
  }
  .cover .swiss { color: #dc2626; }
  .cover .sub { font-size: 14pt; font-weight: 600; color: #b91c1c; }
  .cover .tag { margin-top: 6mm; color: #525252; max-width: 150mm; margin-left: auto; margin-right: auto; }
  .bar { height: 4px; background: #1f2937; margin: 8mm 0; }
  .bar.red { background: #dc2626; height: 3px; }
  .cover-contact { font-size: 11pt; color: #404040; }
  .cover-contact strong { color: #171717; }
  .toc { page-break-after: always; padding-top: 6mm; }
  .toc h1 { font-size: 20pt; margin-bottom: 6mm; }
  .toc li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 2.2mm 0;
    list-style: none;
  }
  .toc-main {
    border-bottom: 1px solid #d4d4d4;
    margin-top: 3mm;
    font-size: 12pt;
  }
  .toc-sub {
    padding-left: 8mm;
    border-bottom: 1px dotted #e5e5e5;
    font-size: 10.5pt;
    color: #404040;
  }
  .toc-sub a { font-weight: 500; }
  .toc ul { padding: 0; margin: 0; }
  .toc a { color: #171717; text-decoration: none; font-weight: 650; }
  .h-chapter {
    page-break-before: always;
    background: #1f2937;
    color: #fff;
    margin: 0 -4mm 4mm;
    padding: 8mm 6mm 6mm;
    font-size: 22pt;
  }
  .count { margin: -2mm 0 6mm; color: #737373; font-size: 10pt; }
  .h-gender {
    margin: 0 0 4mm;
    padding: 8mm 0 2mm;
    border-bottom: 2px solid #dc2626;
    font-size: 14pt;
    color: #1f2937;
    break-before: page;
    page-break-before: always;
    break-after: avoid;
    page-break-after: avoid;
  }
  .card {
    display: block;
    padding: 4mm 0 6mm;
    border-bottom: none;
    break-before: page;
    page-break-before: always;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .h-gender + .card {
    break-before: auto;
    page-break-before: auto;
  }
  .gallery {
    display: flex;
    flex-wrap: wrap;
    gap: 3.5mm;
    margin-top: 4mm;
  }
  .gallery figure {
    margin: 0;
    width: 48mm;
  }
  .gallery img {
    width: 48mm;
    height: 48mm;
    object-fit: cover;
    display: block;
    border-radius: 4px;
    background: #f5f5f5;
    border: 1px solid #e5e5e5;
  }
  .gallery figcaption {
    margin-top: 1.2mm;
    font-size: 8.5pt;
    color: #525252;
    text-align: center;
  }
  .meta h3 { margin: 0 0 1mm; font-size: 12pt; }
  .sku { margin: 0 0 2mm; font-family: ui-monospace, Consolas, monospace; font-size: 9pt; color: #525252; }
  .desc { margin: 0 0 2mm; color: #404040; }
  .line { margin: 1mm 0 0; }
  .badges { margin-bottom: 2mm; }
  .badge {
    display: inline-block;
    margin: 0 1.5mm 1.5mm 0;
    padding: 0.8mm 2.2mm;
    border-radius: 999px;
    background: #fef2f2;
    color: #991b1b;
    font-size: 8pt;
    font-weight: 650;
  }
  table.specs { width: 100%; border-collapse: collapse; margin: 2mm 0; font-size: 9pt; }
  table.specs th { text-align: left; width: 38%; color: #525252; font-weight: 600; padding: 0.6mm 2mm 0.6mm 0; vertical-align: top; }
  table.specs td { padding: 0.6mm 0; }
  .note {
    margin-top: 8mm;
    padding: 4mm;
    background: #fff7ed;
    border: 1px solid #fed7aa;
    font-size: 9.5pt;
  }
  footer.run {
    position: running(footer);
  }
</style>
</head>
<body>
  <section class="cover">
    <div class="cover-top">
      <div class="logo-wrap">
        <img class="logo" src="${esc(logo)}" alt="Trend Swiss"/>
      </div>
      <p class="cover-title">Trend <span class="swiss">Swiss</span></p>
      <p class="sub">Produktkatalog ${year}</p>
      <div class="bar"></div>
      <p class="tag">Stilvoller Komfort für jeden Tag – Ihre Experten für erstklassiges Schuhwerk. Offizielle Generalvertretung international führender Produzenten für die Schweiz.</p>
    </div>
    <div>
      <div class="bar red"></div>
      <div class="cover-contact">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50 · 5200 Brugg · Schweiz</p>
        <p>Tel: +41 77 231 41 29 · E-Mail: info@trendswiss.ch</p>
        <p>www.trendswiss.ch</p>
      </div>
      <p class="note">Dies ist ein Vorab-Katalog zur Orientierung. Preise und Online-Bestellung folgen. Abbildungen können vom Lieferzustand abweichen. Bitte Artikelnummer bei Anfragen angeben.</p>
    </div>
  </section>

  <section class="toc">
    <h1>Inhalt</h1>
    <ul>
      ${toc}
    </ul>
    <p class="note">${catalogProducts.length} Artikel / ${models.length} Modelle im Katalog (gleicher Bestand wie der Online-Shop). Filter wie auf der Website: Clogs, Sandalen, Hausschuhe, Hausschuhe (Zuhause), Medizinische Clogs, Neu – sowie Frauen, Männer, Kinder und Marken Leon / Milami.</p>
  </section>

  ${chaptersHtml}
</body>
</html>
`;
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  await compressAll();
  const html = buildHtml();
  const htmlPath = join(outDir, `TrendSwiss-Produktkatalog-${year}.html`);
  const pdfPath = join(outDir, `TrendSwiss-Produktkatalog-${year}.pdf`);
  writeFileSync(htmlPath, `\uFEFF${html}`, 'utf8');
  console.log(`HTML → ${htmlPath}`);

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
  });
  await browser.close();
  console.log(`PDF  → ${pdfPath}`);
  console.log(`Modelle: ${models.length}, Artikel: ${catalogProducts.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
