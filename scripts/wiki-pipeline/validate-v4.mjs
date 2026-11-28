import { basename, dirname, relative, resolve } from 'node:path';
import { statSync } from 'node:fs';
import { wikiDir } from './lib/paths.mjs';
import { listFiles, readJson } from './lib/io.mjs';
import {
  imageBaseUrl, isEntryLink, isSlug, normalizeWikiLink, numericElementFields,
  resolveWikiImageUrl, transitionFields, widgetReferences,
} from './lib/schema.mjs';

const args = process.argv.slice(2);
const requireImages = args.includes('--require-images');
const roots = args.filter(arg => arg !== '--require-images');
if (roots.length > 1 || roots.some(arg => arg.startsWith('--'))) {
  throw new Error('Usage: validate-v4.mjs [wiki-dir] [--require-images]');
}
const root = resolve(roots[0] ?? wikiDir);
const errors = [];
const warnings = new Set();
let context = '';
const text = value => typeof value === 'string';
const nonempty = value => text(value) && value.trim().length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const date = value => nonempty(value) && Number.isFinite(Date.parse(value));
const count = value => Number.isSafeInteger(value) && value >= 0;
const arrayOf = predicate => value => Array.isArray(value) && value.every(predicate);
const optional = predicate => value => value === undefined || predicate(value);
const shape = fields => value => object(value)
  && Object.entries(fields).every(([field, predicate]) => predicate(value[field]));

const linkWidget = (icon, link = nonempty) => shape({ link, icon, text, style: optional(text) });
const item = shape({ link: nonempty, icon: text, name: text, style: optional(text) });
const conversionItem = shape({
  link: optional(nonempty), icon: text, name: text, style: optional(text), value: optional(text),
});
const textWidget = shape({ text });
const widgets = new Map([
  ...['title', 'subtitle', 'section-header'].map(type => [type, textWidget]),
  ['divider', () => true],
  ['image', shape({ src: nonempty, style: optional(text) })],
  ['video', shape({ src: nonempty })],
  ['body', arrayOf(shape({
    type: value => ['text', 'hotkey', 'link', 'bold'].includes(value),
    data: shape({ text, link: optional(nonempty) }),
  }))],
  ['small-link', linkWidget(text, text)],
  ['large-link', linkWidget(optional(text))],
  ['grid', shape({ items: arrayOf(item) })],
  ['conversion', shape({
    from: arrayOf(conversionItem), fabricator: value => value === null || conversionItem(value), to: arrayOf(conversionItem),
  })],
]);
const element = shape({
  state: nonempty,
  ...Object.fromEntries(numericElementFields.map(field => [field, optional(Number.isFinite)])),
  ...Object.fromEntries(transitionFields.map(field => [field, optional(nonempty)])),
  ...Object.fromEntries(transitionFields.map(field => [`${field}Name`, optional(nonempty)])),
});
const meta = shape({
  slug: isSlug, category: nonempty, elementId: optional(nonempty), dlc: optional(nonempty),
  updatedAt: optional(date), element: optional(element),
});
const searchItem = shape({
  slug: isSlug, link: isEntryLink, title: nonempty, category: nonempty,
  icon: text, style: text, keywords: arrayOf(nonempty),
});

function check(condition, message) {
  if (!condition) errors.push(`${context}: ${message}`);
  return condition;
}

async function load(path) {
  context = relative(root, path);
  try {
    return await readJson(path);
  } catch (error) {
    check(false, error.message);
    return null;
  }
}

function pngFilename(value) {
  return text(value) && /^[^/\\?#%\x00-\x1f\x7f]+\.png$/i.test(value);
}

const manifest = await load(resolve(root, 'manifest.json'));
const manifestValid = check(shape({
  schemaVersion: value => value === 4,
  buildVersion: nonempty, gamePath: nonempty, gameBuild: value => value === null || nonempty(value),
  generatedAt: date, counts: shape({ pages: count, searchItems: count, elements: count }),
  imageBaseUrl: value => value === imageBaseUrl,
  defaultImageExt: value => ['png', 'webp'].includes(value),
  tintedPngImages: arrayOf(pngFilename),
  categories: arrayOf(shape({ id: nonempty, count })),
})(manifest), 'invalid manifest fields');

const assetsDir = resolve(dirname(root), 'images');
const hasAssets = statSync(assetsDir, { throwIfNoEntry: false })?.isDirectory();
let missingImages = 0;
const imageReferences = new Set();
const links = [];
const pages = new Map();
const elementIds = new Set();
const requiredPngs = new Set();

function addLink(link) {
  if (!link) return;
  if (/^\/entry(?:\/|$)/i.test(link)) {
    if (check(isEntryLink(link), `invalid internal link ${link}`)) links.push({ context, link });
  }
}

function addImage(image, style) {
  if (!image) return;
  if (!check(image.startsWith('/images/') || image.startsWith(imageBaseUrl), `invalid V4 image path ${image}`)) return;
  const asset = resolveWikiImageUrl('', image, manifestValid ? manifest : null)
    .split(/[?#]/, 1)[0].slice(imageBaseUrl.length);
  let name;
  try {
    name = decodeURIComponent(asset);
  } catch {
    check(false, `invalid image encoding ${image}`);
    return;
  }
  if (!check(!name.split('/').some(part => !part || part === '.' || part === '..')
    && !/[\\?#\x00-\x1f\x7f]/.test(name) && /\.[a-z0-9]+$/i.test(name), `invalid image filename ${image}`)) return;
  const originalFilename = basename(image.split(/[?#]/, 1)[0]);
  if (pngFilename(originalFilename) && /filter:\s*url\(\s*#colorMultiply-/i.test(style ?? '')) {
    requiredPngs.add(originalFilename);
  }
  // Strict format check: colorMultiply- must be followed by exactly 8 hex digits (RRGGBBAA)
  if (style && /colorMultiply-/.test(style)) {
    check(/colorMultiply-[0-9A-F]{8}[)"']/.test(style),
      `colorMultiply style must use 8-digit uppercase hex RRGGBBAA, got: ${style}`);
  }
  imageReferences.add(name);
}

const pageFiles = (await listFiles(resolve(root, 'pages'))).filter(path => path.endsWith('.json'));
for (const path of pageFiles) {
  const page = await load(path);
  const slug = basename(path, '.json');
  if (!check(shape({
    title: nonempty, link: isEntryLink, parent: optional(nonempty), sections: Array.isArray,
    meta: optional(meta),
  })(page), 'invalid page fields')) continue;
  check(isSlug(slug) && normalizeWikiLink(page.link) === slug, 'filename and page link must agree');
  if (page.meta) check(page.meta.slug === slug, 'meta.slug must match the filename');
  if (page.meta?.elementId) elementIds.add(page.meta.elementId);
  pages.set(slug, page);
  addLink(page.parent);

  for (const [index, section] of page.sections.entries()) {
    if (!check(shape({
      id: optional(text), layout: value => ['grid', 'row', 'col'].includes(value), widgets: Array.isArray,
    })(section), `invalid section ${index}`)) continue;
    for (const [widgetIndex, widget] of section.widgets.entries()) {
      const validate = widgets.get(widget?.type);
      if (!check(validate?.(widget.data), `invalid widget at sections[${index}].widgets[${widgetIndex}]: ${widget?.type}`)) continue;
      for (const { owner, imageKey, linkKey } of widgetReferences(widget)) {
        if (linkKey) addLink(owner[linkKey]);
        if (imageKey) addImage(owner[imageKey], owner.style);
      }
    }
  }
}
context = 'pages';
check(pages.has('home'), 'missing home page');

const search = await load(resolve(root, 'search-index.json'));
const searchSlugs = new Set();
const categories = new Map();
if (check(Array.isArray(search), 'expected an array')) {
  for (const [index, item] of search.entries()) {
    if (!check(searchItem(item), `invalid search item at index ${index}`)) continue;
    check(!searchSlugs.has(item.slug), `duplicate search slug ${item.slug}`);
    searchSlugs.add(item.slug);
    categories.set(item.category, (categories.get(item.category) ?? 0) + 1);
    const page = pages.get(item.slug);
    check(page && item.link === page.link && item.title === page.title
      && (!page.meta || item.category === page.meta.category), `item disagrees with page ${item.slug}`);
    addImage(item.icon, item.style);
  }
  check(searchSlugs.size === pages.size, 'expected one search item per page');
}

if (manifestValid) {
  context = 'manifest.json';
  check(manifest.counts.pages === pages.size, 'page count mismatch');
  check(manifest.counts.searchItems === searchSlugs.size, 'search item count mismatch');
  check(manifest.counts.elements === elementIds.size, 'element count mismatch');
  check(manifest.categories.length === categories.size
    && new Set(manifest.categories.map(({ id }) => id)).size === categories.size
    && manifest.categories.every(({ id, count: total }) => categories.get(id) === total), 'category counts mismatch');
  const tinted = new Set(manifest.tintedPngImages);
  check(tinted.size === manifest.tintedPngImages.length, 'duplicate tinted PNG filename');
  for (const filename of requiredPngs) check(tinted.has(filename), `missing tinted PNG exception ${filename}`);
}
for (const { context: source, link } of links) {
  if (!pages.has(normalizeWikiLink(link))) warnings.add(`${source}: broken internal link ${link}`);
}
if (hasAssets) {
  for (const name of imageReferences) {
    if (!statSync(resolve(assetsDir, name), { throwIfNoEntry: false })?.isFile()) {
      missingImages++;
      warnings.add(`missing image file ${name}`);
    }
  }
} else if (imageReferences.size) {
  warnings.add(`images directory absent; checked ${imageReferences.size} referenced paths but could not verify files`);
}
if (requireImages) {
  context = 'images';
  check(hasAssets && missingImages === 0, 'all referenced image files are required');
}
for (const warning of warnings) console.warn(`WARN ${warning}`);
for (const error of errors) console.error(`FAIL ${error}`);
const status = errors.length ? 'FAIL' : warnings.size ? 'WARN' : 'PASS';
console.log(`${status} ${pages.size} pages, ${searchSlugs.size} search items, ${imageReferences.size} image paths, ${hasAssets ? `${missingImages} missing images` : 'image existence unchecked'}, ${warnings.size} warnings, ${errors.length} errors.`);
process.exitCode = errors.length ? 1 : 0;
