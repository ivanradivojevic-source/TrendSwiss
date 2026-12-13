/**
 * Special LEON mini-catalog PDF (kids slippers + winter + home slippers).
 * Source: catalog/leon-source/scraped.json (from leon.rs)
 * Usage: npx tsx scripts/generate-leon-special-catalog.ts
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const outDir = join(root, 'catalog');
const srcDir = join(outDir, 'leon-source');
const imgDir = join(srcDir, '_img');
const year = new Date().getFullYear();

const IMG_MAX_PX = 720;
const JPEG_QUALITY = 70;

type Scraped = {
  url: string;
  title: string;
  articleNumber: string | null;
  colorLabel: string;
  description: string;
  specifications: { label: string; value: string }[];
  sizes: string[];
  images: string[];
  image: string;
};

type ChapterId = 'kids' | 'winter' | 'home';

type ModelGroup = {
  key: string;
  chapter: ChapterId;
  name: string;
  articleNumber: string;
  description: string;
  specifications: { label: string; value: string }[];
  sizes: string[];
  genderNote?: string;
  /** Kids flyer: 1=Option I, 2=Option II, 3=Option III */
  kidsOption?: 1 | 2 | 3;
  sortOrder?: number;
  colors: { label: string; image: string; images: string[] }[];
};

/** LEON flyer order — Kinderschuhe / Patofne (Option I → II → III). */
type KidsFlyerItem = {
  option: 1 | 2 | 3;
  art: string;
  lo: string;
  colorDe: string;
  /** URL path fragment, e.g. decjia-patofna-i-roze */
  slug: string;
  /** Filename tokens that identify THIS colour's photos (exclude related products). */
  imgMatch: string[];
};

const KIDS_FLYER: KidsFlyerItem[] = [
  // Option I — 19–30 — Art. 226
  { option: 1, art: '226', lo: '226 LO 8', colorDe: 'Rosa', slug: 'decija-patofna-i-roze', imgMatch: ['226-lo-8', 'lo-8-pink'] },
  { option: 1, art: '226', lo: '226 LO 10', colorDe: 'Lila', slug: 'decija-patofna-i-puprle-2', imgMatch: ['puprle-2', 'lo-10'] },
  { option: 1, art: '226', lo: '226 LO 11', colorDe: 'Hellblau', slug: 'decija-patofna-i-plava', imgMatch: ['226-lo-11', 'light-blue'] },
  { option: 1, art: '226', lo: '226 LO 12', colorDe: 'Blau', slug: 'decija-patofna-i-blue-2', imgMatch: ['blue-2', 'lo-12'] },
  // Option II — 19–30 — Art. 112 / 132
  { option: 2, art: '112', lo: '112 LO 3', colorDe: 'Rosa', slug: 'decija-patofna-i-pink', imgMatch: ['patofna-i-pink', '112-lo-3', 'lo-3-pink'] },
  { option: 2, art: '112', lo: '112 LO 4', colorDe: 'Lila', slug: 'decija-patofna-i-purple', imgMatch: ['112-lo-4', 'lo-4-purple'] },
  { option: 2, art: '132', lo: '132 LO 2', colorDe: 'Rosa', slug: 'decija-patofna-i-fuxia-3', imgMatch: ['fuxia-3', '132-lo-2'] },
  { option: 2, art: '112', lo: '112 LO 6', colorDe: 'Grau', slug: 'decija-patofna-i-grey', imgMatch: ['patofna-i-grey', '112-lo-6', 'lo-6'] },
  { option: 2, art: '112', lo: '112 LO 7', colorDe: 'Blau', slug: 'decija-patofna-blue', imgMatch: ['112-lo-7', 'lo-7-blue'] },
  { option: 2, art: '132', lo: '132 LO 1', colorDe: 'Blau', slug: 'decija-patofna-i-blue-1', imgMatch: ['blue-1', '132-lo-1'] },
  // Option III — 31–35 — Art. 112 / 112C
  { option: 3, art: '112', lo: '112 LO 3', colorDe: 'Rosa', slug: 'decija-patofna-ii-pink', imgMatch: ['patofna-ii-pink'] },
  { option: 3, art: '112C', lo: '112C LO 4', colorDe: 'Lila', slug: 'decija-patofna-ii-puprle', imgMatch: ['patofna-ii-puprle'] },
  { option: 3, art: '112C', lo: '112C LO 6', colorDe: 'Grau', slug: 'decija-patofna-ii-grey', imgMatch: ['patofna-ii-grey'] },
  { option: 3, art: '112C', lo: '112C LO 7', colorDe: 'Blau', slug: 'decija-patofna-ii-blue', imgMatch: ['patofna-ii-blue'] },
];

const KIDS_OPTION_META: Record<1 | 2 | 3, { title: string; sizes: string; arts: string }> = {
  1: { title: 'Option I', sizes: '19–30', arts: '226' },
  2: { title: 'Option II', sizes: '19–30', arts: '112 / 132' },
  3: { title: 'Option III', sizes: '31–35', arts: '112 / 112C' },
};

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const COLOR_DE: Record<string, string> = {
  blue: 'Blau',
  'blue 1': 'Blau',
  'blue 2': 'Blau',
  plava: 'Blau',
  grey: 'Grau',
  siva: 'Grau',
  pink: 'Rosa',
  roze: 'Rosa',
  purple: 'Lila',
  puprle: 'Lila',
  'puprle 2': 'Lila',
  ljubicasta: 'Lila',
  'ljubičasta': 'Lila',
  fuxia: 'Fuchsia',
  'fuxia 3': 'Fuchsia',
  ciklama: 'Cyclamen',
  braon: 'Braun',
  'tamno braon': 'Dunkelbraun',
  teget: 'Anthrazit',
  crna: 'Schwarz',
  black: 'Schwarz',
  navy: 'Anthrazit',
  brown: 'Braun',
  beige: 'Beige',
  bež: 'Beige',
  bez: 'Beige',
  white: 'Weiss',
  bela: 'Weiss',
};

function colorDe(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (COLOR_DE[key]) return COLOR_DE[key];
  // strip trailing numbers like "BLUE 1"
  const base = key.replace(/\s+\d+$/, '');
  if (COLOR_DE[base]) return COLOR_DE[base];
  return raw.trim();
}

function specLabelDe(label: string): string {
  const map: Record<string, string> = {
    'Sastav lica': 'Obermaterial',
    Podnožje: 'Fussbett',
    Detalji: 'Details',
    Đon: 'Laufsohle',
    Don: 'Laufsohle',
  };
  return map[label] || label;
}

function specValueDe(value: string): string {
  return value
    .replace(/Prirodna koža/gi, 'Naturleder')
    .replace(/prirodne kože/gi, 'Naturleder')
    .replace(/Tekstil i prirodna koža/gi, 'Textil und Naturleder')
    .replace(/tekstila i prirodne kože/gi, 'Textil und Naturleder')
    .replace(/Eko krzno/gi, 'Kunstfell')
    .replace(/eko krzna/gi, 'Kunstfell')
    .replace(/Pamuk i tekstil/gi, 'Baumwolle und Textil')
    .replace(/Pamuk i poliester/gi, 'Baumwolle und Polyester')
    .replace(/pamuka i poliestera/gi, 'Baumwolle und Polyester')
    .replace(/Poliuretan/gi, 'Polyurethan')
    .replace(/Termoplastična guma/gi, 'Thermoplastisches Gummi')
    .replace(/Metalne kopče sa individualnim podešavanjem/gi, 'Metallschnallen mit individueller Einstellung')
    .replace(/Podesivi čičak/gi, 'Verstellbarer Klettverschluss');
}

function descriptionDe(text: string): string {
  const t = text.trim();
  const map: [RegExp, string][] = [
    [
      /^Dečija anatomska patofna sa posebno oblikovanim gazištem\.?\s*Izrađena od tekstila i prirodne kože\.?$/i,
      'Anatomischer Kinderhausschuh mit speziell geformtem Fussbett. Hergestellt aus Textil und Naturleder.',
    ],
    [
      /^Ženska anatomska papuča sa posebno oblikovanim gazištem i masažnim gelom\.?\s*Izrađena od eko krzna i prirodne kože\.?$/i,
      'Anatomische Damenpantolette mit speziell geformtem Fussbett und Massagegel. Hergestellt aus Kunstfell und Naturleder.',
    ],
    [
      /^Ženska anatomska klompa sa posebno oblikovanim gazištem i masažnim gelom\.?\s*Izrađena od prirodne kože i eko krzna\.?$/i,
      'Anatomischer Damenclog mit speziell geformtem Fussbett und Massagegel. Hergestellt aus Naturleder und Kunstfell.',
    ],
    [
      /^Muška anatomska klompa sa posebno oblikovanim gazištem i masažnim gelom\.?\s*Izrađena od prirodne kože i eko krzna\.?$/i,
      'Anatomischer Herrenclog mit speziell geformtem Fussbett und Massagegel. Hergestellt aus Naturleder und Kunstfell.',
    ],
    [
      /^Muška anatomska papuča sa posebno oblikovanim gazištem i masažnim gelom\.?\s*Izrađena od eko krzna i prirodne kože\.?$/i,
      'Anatomische Herrenpantolette mit speziell geformtem Fussbett und Massagegel. Hergestellt aus Kunstfell und Naturleder.',
    ],
    [
      /^Ženska anatomska papuča sa posebno oblikovanim gazištem\.?\s*Izrađena od pamuka i poliestera\.?\.?$/i,
      'Anatomischer Damenhausschuh mit speziell geformtem Fussbett. Hergestellt aus Baumwolle und Polyester.',
    ],
    [
      /^Muška anatomska papuča sa posebno oblikovanim gazištem\.?\s*Izrađena od pamuka i poliestera\.?\.?$/i,
      'Anatomischer Herrenhausschuh mit speziell geformtem Fussbett. Hergestellt aus Baumwolle und Polyester.',
    ],
  ];
  for (const [re, de] of map) {
    if (re.test(t)) return de;
  }
  return specValueDe(t);
}

function modelNameDe(chapter: ChapterId, art: string, rawName: string): string {
  const n = rawName.replace(/\s+/g, ' ').trim();
  if (chapter === 'home') return `Hausschuh ${art}`;
  if (chapter === 'kids') return 'Kinderhausschuh';
  const winterMap: Record<string, string> = {
    TARA: 'Tara (Winterclog)',
    ETNA: 'Etna (Winterpantolette)',
    SIBILLIA: 'Sibillia (Winterpantolette)',
  };
  for (const [k, v] of Object.entries(winterMap)) {
    if (n.toUpperCase().includes(k)) return v;
  }
  if (/4770M/i.test(n) || art === '4770M') return 'Herren-Winterclog 4770M';
  if (/4771M/i.test(n) || art === '4771M') return 'Herren-Winterpantolette 4771M';
  return n;
}

function slugOf(url: string): string {
  const m = url.match(/\/p\/([^/]+)\/?$/i);
  return (m?.[1] || '').toLowerCase();
}

function filterImagesByMatch(images: string[], match: string[]): string[] {
  const tokens = match.map((t) => t.toLowerCase());
  const full = images.filter((u) => {
    const f = u.toLowerCase();
    if (/-\d{2,4}x\d{2,4}\./.test(f)) return false;
    return tokens.some((t) => f.includes(t));
  });
  if (full.length) return full;
  // fallback: any non-thumb that matches token (incl. if only thumbs exist)
  return images.filter((u) => {
    const f = u.toLowerCase();
    return tokens.some((t) => f.includes(t)) && !/-\d{2,4}x\d{2,4}\./.test(f);
  });
}

function normalizeArticle(a: string | null | undefined): string {
  return (a || '').toUpperCase().replace(/\s+/g, '');
}

function baseName(title: string): string {
  const cleaned = title.replace(/\s+/g, ' ').trim();
  const parts = cleaned.split(/\s*[–—]\s*/);
  if (parts.length >= 2) return parts.slice(0, -1).join(' – ').trim();
  return cleaned;
}

function colorFromTitle(title: string, fallback: string): string {
  const parts = title.split(/\s*[–—-]\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 1];
  return fallback || '';
}

function pickMainImage(p: Scraped): string {
  const art = (p.articleNumber || '').replace('/', '-');
  const candidates = p.images.filter((u) => {
    const low = u.toLowerCase();
    if (/-150x\d+/.test(low) || /-300x\d+/.test(low) || /-768x\d+/.test(low)) return false;
    if (/-1024x\d+/.test(low) && !low.includes(art.toLowerCase())) return false;
    return true;
  });
  // Prefer filename containing article / LO code
  const preferred = candidates.find((u) => {
    const f = u.toLowerCase();
    return (
      (art && f.includes(art.toLowerCase())) ||
      f.includes('lo-') ||
      f.includes(p.colorLabel.toLowerCase().split(' ')[0] || '___')
    );
  });
  return preferred || candidates[0] || p.image || '';
}

function uniqueImages(p: Scraped): string[] {
  const cleaned = (p.images || [])
    .map((u) => u.split('?')[0])
    .filter((u) => {
      const low = u.toLowerCase();
      if (!u) return false;
      if (/logo|favicon|placeholder|icon-/i.test(low)) return false;
      if (/-\d{2,4}x\d{2,4}\./.test(low)) return false;
      return true;
    });
  const main = pickMainImage({ ...p, images: cleaned.length ? cleaned : p.images });
  const rest = cleaned.filter((u) => u !== main);
  const out = [main, ...rest].filter(Boolean);
  const seen = new Set<string>();
  // Keep all gallery angles (typically 3–6 per colour)
  return out.filter((u) => (seen.has(u) ? false : (seen.add(u), true))).slice(0, 8);
}

function chapterFor(p: Scraped): ChapterId | null {
  const art = normalizeArticle(p.articleNumber);
  const title = p.title.toLowerCase();
  if (['112', '132', '226', '112C'].includes(art) || title.includes('patofna')) return 'kids';
  if (
    ['4256/1', '4014/1', '7033/1', '4770M', '4771M'].includes(art) ||
    title.includes('zimska') ||
    title.includes('tara') ||
    title.includes('etna') ||
    title.includes('sibill')
  ) {
    return 'winter';
  }
  if (['050', '051'].includes(art) || title.includes('kućna') || title.includes('kucna')) return 'home';
  return null;
}

function genderNote(p: Scraped): string | undefined {
  const art = normalizeArticle(p.articleNumber);
  if (art === '050') return 'Frauen';
  if (art === '051') return 'Männer';
  if (art === '4770M' || art === '4771M') return 'Männer';
  if (['4256/1', '4014/1', '7033/1'].includes(art)) return 'Frauen';
  if (['112', '132', '226'].includes(art)) return 'Kinder';
  return undefined;
}

function groupKidsByFlyer(raw: Scraped[]): ModelGroup[] {
  const bySlug = new Map<string, Scraped>();
  for (const p of raw) {
    const s = slugOf(p.url);
    if (s) bySlug.set(s, p);
  }

  const groups: ModelGroup[] = [];
  for (const opt of [1, 2, 3] as const) {
    const items = KIDS_FLYER.filter((x) => x.option === opt);
    const meta = KIDS_OPTION_META[opt];
    const colors: ModelGroup['colors'] = [];
    let description = '';
    let specifications: ModelGroup['specifications'] = [];
    const sizeSet = new Set<string>();
    const arts = new Set<string>();

    for (const item of items) {
      const p = bySlug.get(item.slug);
      if (!p) {
        console.warn(`Kids flyer missing scrape: ${item.slug} (${item.lo})`);
        continue;
      }
      arts.add(item.art);
      for (const sz of p.sizes) sizeSet.add(sz);
      if (!description && p.description) description = descriptionDe(p.description);
      if (!specifications.length && p.specifications.length) {
        specifications = p.specifications.map((s) => ({
          label: specLabelDe(s.label),
          value: specValueDe(s.value),
        }));
      }
      // Prefer full gallery from scrape; fall back to token filter if related imgs slipped in
      let imgs = uniqueImages(p);
      const matched = filterImagesByMatch(imgs.length ? imgs : p.images, item.imgMatch);
      if (matched.length >= 2) imgs = matched.slice(0, 8);
      else if (matched.length === 1 && imgs.length <= 1) imgs = matched;
      const main = imgs[0] || p.image;
      colors.push({
        label: `${item.lo} · ${item.colorDe}`,
        image: main,
        images: imgs,
      });
    }

    if (!colors.length) continue;
    groups.push({
      key: `kids::option-${opt}`,
      chapter: 'kids',
      name: `Kinderhausschuh – ${meta.title}`,
      articleNumber: meta.arts,
      description,
      specifications,
      sizes: meta.sizes.split('–').length
        ? Array.from(sizeSet).sort((a, b) => Number(a) - Number(b))
        : [],
      genderNote: 'Kinder',
      kidsOption: opt,
      sortOrder: opt,
      colors,
    });
    // Prefer flyer size range label over scraped (Option III = 31–35)
    const g = groups[groups.length - 1];
    g.sizes = meta.sizes.includes('–')
      ? (() => {
          const [a, b] = meta.sizes.split('–').map((x) => Number(x.trim()));
          const out: string[] = [];
          for (let i = a; i <= b; i++) out.push(String(i));
          return out;
        })()
      : g.sizes;
  }
  return groups;
}

function groupProducts(raw: Scraped[]): ModelGroup[] {
  const kids = groupKidsByFlyer(raw);
  const map = new Map<string, ModelGroup>();

  for (const p of raw) {
    const chapter = chapterFor(p);
    if (!chapter || chapter === 'kids') continue; // kids handled by flyer map
    const art = p.articleNumber || 'unknown';
    // 4270 on leon.rs is the same photo set as flyer 4770M — skip duplicate listing
    if (normalizeArticle(art) === '4270') continue;
    const name = baseName(p.title);
    const key = `${chapter}::${normalizeArticle(art)}`;
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        chapter,
        name: modelNameDe(chapter, art, name),
        articleNumber: art,
        description: descriptionDe(p.description),
        specifications: p.specifications.map((s) => ({
          label: specLabelDe(s.label),
          value: specValueDe(s.value),
        })),
        sizes: p.sizes,
        genderNote: genderNote(p),
        colors: [],
      };
      map.set(key, g);
    }
    if (!g.description && p.description) g.description = descriptionDe(p.description);
    if (!g.specifications.length && p.specifications.length) {
      g.specifications = p.specifications.map((s) => ({
        label: specLabelDe(s.label),
        value: specValueDe(s.value),
      }));
    }
    if ((!g.sizes || !g.sizes.length) && p.sizes.length) g.sizes = p.sizes;
    const imgs = uniqueImages(p);
    const label = colorDe(colorFromTitle(p.title, p.colorLabel));
    const existing = g.colors.find((c) => c.label.toLowerCase() === label.toLowerCase());
    if (!existing) {
      g.colors.push({ label, image: imgs[0] || p.image, images: imgs });
    } else {
      // Merge extra angles if another listing of same colour exists
      for (const im of imgs) {
        if (!existing.images.includes(im)) existing.images.push(im);
      }
      existing.images = existing.images.slice(0, 8);
    }
  }

  // Attach 4270 gallery angles onto 4770M (same photos, better coverage)
  const extras4270 = raw.filter((p) => normalizeArticle(p.articleNumber) === '4270');
  for (const p of extras4270) {
    const g = map.get(`winter::4770M`);
    if (!g) break;
    const label = colorDe(colorFromTitle(p.title, p.colorLabel));
    const imgs = uniqueImages(p);
    const existing = g.colors.find((c) => c.label.toLowerCase() === label.toLowerCase());
    if (existing) {
      for (const im of imgs) {
        if (!existing.images.includes(im)) existing.images.push(im);
      }
      existing.images = existing.images.slice(0, 8);
      if (!existing.image) existing.image = imgs[0] || p.image;
    } else if (imgs.length) {
      g.colors.push({ label, image: imgs[0], images: imgs });
    }
  }

  const winterHome = Array.from(map.values()).sort((a, b) => {
    const chap = a.chapter.localeCompare(b.chapter);
    if (chap) return chap;
    return a.articleNumber.localeCompare(b.articleNumber) || a.name.localeCompare(b.name, 'de');
  });
  return [...kids, ...winterHome];
}

const imgMap = new Map<string, string>();

async function loadImageBuffer(src: string): Promise<Buffer | null> {
  try {
    if (src.startsWith('http://') || src.startsWith('https://')) {
      const res = await fetch(src, {
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    }
    const abs = resolve(root, 'public', src.replace(/^\//, ''));
    if (!existsSync(abs)) return null;
    return readFileSync(abs);
  } catch {
    return null;
  }
}

async function compressOne(src: string, isLogo = false): Promise<void> {
  const key = createHash('sha1').update(src).digest('hex').slice(0, 16);
  const fileName = isLogo ? 'logo-cover.png' : `${key}-${IMG_MAX_PX}q${JPEG_QUALITY}.jpg`;
  const out = join(imgDir, fileName);
  if (!existsSync(out)) {
    const buf = await loadImageBuffer(src);
    if (!buf) return;
    try {
      if (isLogo) {
        await sharp(buf).flatten({ background: '#ffffff' }).png().toFile(out);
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
  imgMap.set(src, `./leon-source/_img/${fileName}`);
}

function localSrc(src: string): string {
  return imgMap.get(src) || src;
}

async function compressAll(groups: ModelGroup[]): Promise<void> {
  mkdirSync(imgDir, { recursive: true });
  const srcs = new Set<string>(['/logo-icon.png']);
  for (const g of groups) {
    for (const c of g.colors) {
      if (c.image) srcs.add(c.image);
      for (const im of c.images) srcs.add(im);
    }
  }
  const list = Array.from(srcs);
  console.log(`Slike: ${list.length}`);
  let i = 0;
  const workers = Array.from({ length: 8 }, async () => {
    while (i < list.length) {
      const src = list[i++];
      await compressOne(src, src === '/logo-icon.png');
    }
  });
  await Promise.all(workers);
}

function renderCard(g: ModelGroup): string {
  const specs = g.specifications
    .map(
      (s) =>
        `<tr><th>${esc(s.label)}</th><td>${esc(s.value)}</td></tr>`
    )
    .join('');
  const badges = [g.genderNote, 'Leon']
    .filter(Boolean)
    .map((b) => `<span class="badge">${esc(b!)}</span>`)
    .join('');
  // All angles per colour — caption on the colour group, not each frame
  const gallery = `<div class="galleries">${g.colors
    .map((c) => {
      const shots = (c.images.length ? c.images : [c.image]).filter(Boolean);
      const figs = shots
        .map(
          (im, i) => `<figure>
          <img src="${esc(localSrc(im))}" alt="${esc(g.name)} ${esc(c.label)}" />
          <figcaption>${shots.length > 1 ? `${i + 1}/${shots.length}` : ''}</figcaption>
        </figure>`
        )
        .join('');
      return `<div class="color-block">
        <p class="color-title">${esc(c.label)}</p>
        <div class="gallery">${figs}</div>
      </div>`;
    })
    .join('')}</div>`;

  return `<article class="card">
    <div class="meta">
      <div class="badges">${badges}</div>
      <h3>${esc(g.name)}</h3>
      <p class="sku">Art.-Nr. ${esc(g.articleNumber)}</p>
      ${g.description ? `<p class="desc">${esc(g.description)}</p>` : ''}
      ${specs ? `<table class="specs">${specs}</table>` : ''}
      ${g.sizes.length ? `<p class="line"><strong>Grössen:</strong> ${esc(g.sizes.join(', '))}</p>` : ''}
      ${g.colors.length ? `<p class="line"><strong>Farben:</strong> ${esc(g.colors.map((c) => c.label).join(' · '))}</p>` : ''}
    </div>
    ${gallery}
  </article>`;
}

function renderKidsOptionBlock(g: ModelGroup, firstInChapter: boolean): string {
  const opt = g.kidsOption!;
  const meta = KIDS_OPTION_META[opt];
  const card = renderCard(g).replace(
    '<article class="card">',
    `<article class="card${firstInChapter ? ' first' : ''}">`
  );
  return `<div class="option-block">
    <header class="option-head${firstInChapter ? '' : ' break'}">
      <h2>${esc(meta.title)}</h2>
      <p>Grössen ${esc(meta.sizes)} · Art.-Nr. ${esc(meta.arts)}</p>
    </header>
    ${card}
  </div>`;
}

function chapterHtml(
  id: string,
  title: string,
  subtitle: string,
  groups: ModelGroup[]
): string {
  if (!groups.length) return '';
  const isKids = id === 'kids';
  const sorted = isKids
    ? [...groups].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
    : [...groups].sort(
        (a, b) => a.articleNumber.localeCompare(b.articleNumber) || a.name.localeCompare(b.name, 'de')
      );

  let body: string;
  if (isKids) {
    body = sorted
      .map((g, i) => renderKidsOptionBlock(g, i === 0))
      .join('\n');
  } else {
    const [first, ...rest] = sorted;
    const firstCard = renderCard(first).replace('<article class="card">', '<article class="card first">');
    body = [firstCard, ...rest.map(renderCard)].join('\n');
  }

  return `<section class="chapter" id="${esc(id)}">
    <header class="chapter-head">
      <h1 class="h-chapter">${esc(title)}</h1>
      <p class="count">${esc(subtitle)} · ${groups.length} Modelle</p>
    </header>
    ${body}
  </section>`;
}

function buildHtml(groups: ModelGroup[]): string {
  const kids = groups.filter((g) => g.chapter === 'kids');
  const winter = groups.filter((g) => g.chapter === 'winter');
  const home = groups.filter((g) => g.chapter === 'home');
  const logo = localSrc('/logo-icon.png');

  const toc = [
    kids.length
      ? `<li class="toc-main"><a href="#kids">Kinderschuhe</a> <span>${kids.length}</span></li>`
      : '',
    winter.length
      ? `<li class="toc-main"><a href="#winter">Winterkollektion</a> <span>${winter.length}</span></li>`
      : '',
    home.length
      ? `<li class="toc-main"><a href="#home">Hausschuhe</a> <span>${home.length}</span></li>`
      : '',
    `<li class="toc-main"><a href="#kontakt">Kontakt / Impressum</a> <span></span></li>`,
  ].join('');

  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<title>TrendSwiss – LEON Spezialkatalog ${year}</title>
<style>
  @page { size: A4; margin: 14mm 12mm 22mm; }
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
  .cover .tag { margin-top: 6mm; color: #525252; max-width: 160mm; margin-left: auto; margin-right: auto; }
  .bar { height: 4px; background: #1f2937; margin: 8mm 0; }
  .bar.red { background: #dc2626; height: 3px; }
  .cover-contact { font-size: 11pt; color: #404040; }
  .cover-contact strong { color: #171717; }
  .toc { page-break-after: always; padding-top: 6mm; }
  .toc h1 { font-size: 20pt; margin-bottom: 6mm; }
  .toc ul { padding: 0; margin: 0; }
  .toc li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding: 3mm 0;
    list-style: none;
    border-bottom: 1px solid #d4d4d4;
  }
  .toc a { color: #171717; text-decoration: none; font-weight: 650; }
  .chapter-head {
    page-break-before: always;
    break-before: page;
  }
  .h-chapter {
    background: #1f2937;
    color: #fff;
    margin: 0 -4mm 3mm;
    padding: 6mm 6mm 5mm;
    font-size: 20pt;
  }
  .count { margin: 0 0 3mm; color: #737373; font-size: 10pt; }
  .card {
    display: block;
    padding: 4mm 0 6mm;
    break-before: page;
    page-break-before: always;
    break-inside: auto;
    page-break-inside: auto;
  }
  .card.first {
    break-before: auto;
    page-break-before: auto;
    padding-top: 2mm;
  }
  .option-head {
    margin: 2mm 0 3mm;
    padding: 3mm 4mm;
    background: #f3f4f6;
    border-left: 4px solid #1f2937;
  }
  .option-head.break {
    break-before: page;
    page-break-before: always;
  }
  .option-head h2 {
    margin: 0;
    font-size: 14pt;
    color: #1f2937;
  }
  .option-head p {
    margin: 1mm 0 0;
    color: #525252;
    font-size: 10pt;
  }
  .option-block .card {
    break-before: auto;
    page-break-before: auto;
  }
  .galleries { margin-top: 3mm; }
  .color-block {
    margin: 0 0 4mm;
    padding-bottom: 2mm;
    border-bottom: 1px solid #e5e5e5;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .color-block:last-child { border-bottom: 0; }
  .color-title {
    margin: 0 0 2mm;
    font-size: 10pt;
    font-weight: 700;
    color: #1f2937;
  }
  .gallery {
    display: flex;
    flex-wrap: wrap;
    gap: 2.5mm;
  }
  .gallery figure { margin: 0; width: 40mm; }
  .gallery img {
    width: 40mm; height: 40mm; object-fit: cover; display: block;
    border-radius: 4px; background: #f5f5f5; border: 1px solid #e5e5e5;
  }
  .gallery figcaption {
    margin-top: 0.8mm; font-size: 7.5pt; color: #737373; text-align: center;
    min-height: 2.5mm;
  }
  /* Kids options pack many angles — allow card to flow across pages */
  .option-block .card {
    break-inside: auto;
    page-break-inside: auto;
  }
  .meta h3 { margin: 0 0 1mm; font-size: 12pt; }
  .sku { margin: 0 0 2mm; font-family: ui-monospace, Consolas, monospace; font-size: 9pt; color: #525252; }
  .desc { margin: 0 0 2mm; color: #404040; }
  .line { margin: 1mm 0 0; }
  .badges { margin-bottom: 2mm; }
  .badge {
    display: inline-block; margin: 0 1.5mm 1.5mm 0; padding: 0.8mm 2.2mm;
    border-radius: 999px; background: #fef2f2; color: #991b1b; font-size: 8pt; font-weight: 650;
  }
  table.specs { width: 100%; border-collapse: collapse; margin: 2mm 0; font-size: 9pt; }
  table.specs th { text-align: left; width: 38%; color: #525252; font-weight: 600; padding: 0.6mm 2mm 0.6mm 0; vertical-align: top; }
  table.specs td { padding: 0.6mm 0; }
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
    padding: 5mm 8mm 3mm;
    border-radius: 4mm;
  }
  .imprint img.logo { height: 36mm; width: auto; display: block; }
</style>
</head>
<body>
  <section class="cover">
    <div class="cover-top">
      <div class="logo-wrap">
        <img class="logo" src="${esc(logo)}" alt="Trend Swiss"/>
      </div>
      <p class="cover-title">Trend <span class="swiss">Swiss</span></p>
      <p class="sub">LEON Spezialkatalog ${year}</p>
      <div class="bar"></div>
      <p class="tag">Kinderschuhe, Winterkollektion und Hausschuhe – ausgewählte LEON-Modelle für die Schweiz. Offizielle Generalvertretung.</p>
    </div>
    <div>
      <div class="bar red"></div>
      <div class="cover-contact">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50 · 5200 Brugg · Schweiz</p>
        <p>Tel: +41 77 231 41 29 · E-Mail: info@trendswiss.ch</p>
        <p>www.trendswiss.ch</p>
      </div>
      <p class="note">Vorab-Katalog zur Orientierung. Preise und Online-Bestellung folgen. Bitte Artikelnummer bei Anfragen angeben. Abbildungen können vom Lieferzustand abweichen.</p>
    </div>
  </section>

  <section class="toc">
    <h1>Inhalt</h1>
    <ul>${toc}</ul>
    <p class="note">Quellen: LEON-Flyer (Kinderschuhe, Winterkollektion, Hausschuhe). Produktdaten und Bilder von leon.rs.</p>
  </section>

  ${chapterHtml('kids', 'Kinderschuhe', 'Option I → II → III (wie im LEON-Flyer)', kids)}
  ${chapterHtml('winter', 'Winterkollektion', 'Gefütterte Modelle', winter)}
  ${chapterHtml('home', 'Hausschuhe', 'Hausschuhe 050 / 051', home)}

  <section class="imprint" id="kontakt">
    <div class="imprint-inner">
      <div class="logo-wrap">
        <img class="logo" src="${esc(logo)}" alt="Trend Swiss"/>
      </div>
      <p class="cover-title" style="margin-top:6mm;font-size:22pt;">Trend <span class="swiss">Swiss</span></p>
      <p class="sub" style="font-size:12pt;">Ihr Partner für LEON in der Schweiz</p>
      <div class="bar" style="margin:6mm auto;max-width:80mm;"></div>
      <div class="cover-contact" style="text-align:center;">
        <p><strong>TrendSwiss GmbH</strong></p>
        <p>Bodenackerstrasse 50</p>
        <p>5200 Brugg · Schweiz</p>
        <p style="margin-top:3mm;">Tel: +41 77 231 41 29</p>
        <p>E-Mail: info@trendswiss.ch</p>
        <p>Web: www.trendswiss.ch</p>
      </div>
      <div class="bar red" style="margin:8mm auto 4mm;max-width:80mm;"></div>
      <p style="text-align:center;color:#525252;font-size:9.5pt;max-width:140mm;margin:0 auto;">
        Offizielle Generalvertretung international führender Produzenten für die Schweiz.
        Bitte Artikelnummer bei Anfragen angeben.
      </p>
      <p style="text-align:center;margin-top:6mm;font-weight:650;color:#b91c1c;">
        TrendSwiss GmbH – Schritt für Schritt mehr Wohlbefinden.
      </p>
    </div>
  </section>
</body>
</html>`;
}

async function main() {
  const scrapedPath = join(srcDir, 'scraped.json');
  if (!existsSync(scrapedPath)) {
    throw new Error(`Missing ${scrapedPath} – run catalog/leon-source/scrape.py first`);
  }
  const raw = JSON.parse(readFileSync(scrapedPath, 'utf8')) as Scraped[];
  const groups = groupProducts(raw);
  console.log(
    `Groups: ${groups.length} (kids=${groups.filter((g) => g.chapter === 'kids').length}, winter=${groups.filter((g) => g.chapter === 'winter').length}, home=${groups.filter((g) => g.chapter === 'home').length})`
  );

  await compressAll(groups);
  const html = buildHtml(groups);
  const htmlPath = join(outDir, `TrendSwiss-LEON-Spezialkatalog-${year}.html`);
  const pdfPath = join(outDir, `TrendSwiss-LEON-Spezialkatalog-${year}.pdf`);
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
  const logoFooterPath = join(imgDir, 'logo-cover.png');
  let logoDataUri = '';
  if (existsSync(logoFooterPath)) {
    const png = readFileSync(logoFooterPath);
    logoDataUri = `data:image/png;base64,${png.toString('base64')}`;
  }

  const footerTemplate = `<div style="width:100%;padding:0 12mm;box-sizing:border-box;font-family:Segoe UI,Calibri,Arial,sans-serif;color:#404040;border-top:1px solid #d4d4d4;padding-top:2.5mm;display:flex;align-items:center;justify-content:space-between;gap:4mm;font-size:7.5pt;line-height:1.35;">
  <div style="display:flex;align-items:center;gap:3mm;min-width:0;flex:1;">
    ${logoDataUri ? `<img src="${logoDataUri}" style="height:9mm;width:auto;display:block;background:#fff;" />` : ''}
    <div style="min-width:0;">
      <div style="font-weight:700;color:#171717;font-size:8pt;">TrendSwiss GmbH</div>
      <div>Bodenackerstrasse 50 · 5200 Brugg · Schweiz</div>
      <div>Tel +41 77 231 41 29 · info@trendswiss.ch · www.trendswiss.ch</div>
    </div>
  </div>
  <div style="flex-shrink:0;color:#737373;font-size:8pt;white-space:nowrap;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>
</div>`;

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
    margin: { top: '14mm', right: '12mm', bottom: '22mm', left: '12mm' },
  });
  await browser.close();
  console.log(`PDF  → ${pdfPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
