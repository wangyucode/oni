import { mkdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { codexExportPath, v4ExportManifestPath, wikiDir } from './lib/paths.mjs';
import { listFiles, readJson, writeJson } from './lib/io.mjs';
import {
  imageBaseUrl, isSlug, normalizeWikiLink, numericElementFields, transitionFields, widgetReferences,
} from './lib/schema.mjs';

/* ── Load V4 Mod export ─────────────────────────────────────── */

const exportManifest = await readJson(v4ExportManifestPath);
const codex = await readJson(codexExportPath);

const pages = new Map();
const tintedPngImages = new Set();
const icons = new Map();

// Build sub-entry → parent entry map so links to sub-entries (critters, seeds, boosters) resolve cleanly
const topEntrySlugs = new Set(
  codex.entries.filter(e => !e.disabled).map(e => normalizeWikiLink(e.id)),
);
const entriesBySlug = new Map(codex.entries.filter(e => !e.disabled).map(e => [normalizeWikiLink(e.id), e]));
const subEntryToParent = new Map();
for (const entry of codex.entries) {
  if (entry.disabled) continue;
  for (const sub of entry.subEntries ?? []) {
    if (sub.disabled || !sub.id) continue;
    const subSlug = normalizeWikiLink(sub.id);
    if (subSlug && !topEntrySlugs.has(subSlug) && !subEntryToParent.has(subSlug)) {
      subEntryToParent.set(subSlug, entry.id);
    }
  }
}

function resolveEntryLink(rawId) {
  if (!rawId) return '';
  const slug = normalizeWikiLink(rawId);
  const targetId = subEntryToParent.get(slug) ?? rawId;
  return `/entry/${encodeURIComponent(targetId)}`;
}

/* ── Helpers ─────────────────────────────────────────────────── */

function addPage(slug, page) {
  if (!isSlug(slug)) throw new Error(`Invalid page slug: ${slug}`);
  if (pages.has(slug)) throw new Error(`Duplicate page slug: ${slug}`);
  pages.set(slug, page);
}

/** Strip Unity rich-text markup from a string, returning plain text. */
function stripMarkup(text) {
  if (!text) return '';
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(link|style|color|size|b|i|u|s|sprite|align|font|mark|indent|voffset|nobr|sub|sup|smallcaps|alpha|uppercase|lowercase)(?=[\s=>/])[^>]*>/gi, '')
    .trim();
}

/** Parse inline Unity markup into body segments: text, bold, link. */
function parseRichText(raw) {
  if (!raw) return [];
  const segments = [];
  // Replace <br> with newline first
  const text = raw.replace(/<br\s*\/?>/gi, '\n');
  // Regex to match <link="ID">text</link>, <b>text</b>, <color=...>text</color>, <style=...>text</style>
  const pattern = /<link=["']?([^"'>]+)["']?>(.*?)<\/link>|<b>(.*?)<\/b>|<color=[^>]*>(.*?)<\/color>|<style=[^>]*>(.*?)<\/style>/gi;
  let lastIndex = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    // Push preceding plain text
    if (match.index > lastIndex) {
      const plain = stripOtherTags(text.slice(lastIndex, match.index));
      if (plain) segments.push({ type: 'text', data: { text: plain } });
    }
    if (match[1] !== undefined) {
      // <link="ID">text</link>
      const linkId = match[1];
      const innerText = stripMarkup(match[2]);
      segments.push({
        type: 'link',
        data: { text: innerText, link: resolveEntryLink(linkId) },
      });
    } else if (match[3] !== undefined) {
      // <b>text</b>
      segments.push({ type: 'bold', data: { text: stripMarkup(match[3]) } });
    } else if (match[4] !== undefined) {
      // <color=...>text</color> — treat as plain text
      const inner = stripMarkup(match[4]);
      if (inner) segments.push({ type: 'text', data: { text: inner } });
    } else if (match[5] !== undefined) {
      // <style=...>text</style> — treat as plain text
      const inner = stripMarkup(match[5]);
      if (inner) segments.push({ type: 'text', data: { text: inner } });
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) {
    const plain = stripOtherTags(text.slice(lastIndex));
    if (plain) segments.push({ type: 'text', data: { text: plain } });
  }
  return segments.length ? segments : [{ type: 'text', data: { text: stripMarkup(raw) } }];
}

/** Remove any remaining tags (sub, sup, etc.) */
function stripOtherTags(s) {
  return s.replace(/<\/?(sub|sup|smallcaps|alpha|size|sprite|indent|voffset|nobr|uppercase|lowercase|font|mark|align)(?=[\s=>/])[^>]*>/gi, '').trim();
}

/** Build an icon object { file, tintHex } → V4 path string /images/file + optional CSS style */
function iconToV4(iconObj) {
  if (!iconObj || !iconObj.file) return { icon: '', style: '' };
  const icon = `/images/${iconObj.file}`;
  let style = '';
  if (iconObj.tintHex) {
    // Normalize to 8-char uppercase RRGGBBAA hex (append FF alpha if 6-char)
    let hex = iconObj.tintHex.replace(/^#/, '').toUpperCase();
    if (hex.length === 6) hex += 'FF';
    if (!/^[0-9A-F]{8}$/.test(hex)) {
      throw new Error(`Invalid tintHex "${iconObj.tintHex}" for icon ${iconObj.file}`);
    }
    style = `filter: url(#colorMultiply-${hex})`;
    tintedPngImages.add(iconObj.file);
  }
  return { icon, style };
}

/** Determine DLC label from entry DLC restriction arrays. */
function dlcLabel(entry) {
  const req = entry.requiredDlcIds;
  if (!req || !req.length) return undefined;
  const dlcMap = {
    EXPANSION1_ID: 'spaced_out',
    DLC2_ID: 'dlc2',
    DLC3_ID: 'dlc3',
    DLC4_ID: 'dlc4',
    DLC5_ID: 'dlc5',
  };
  return req.map(id => dlcMap[id] || id).join(',');
}

/** Map contentLayout string to V4 layout. */
function mapLayout(layout) {
  switch (layout) {
    case 'Horizontal': return 'row';
    case 'Grid': case 'GridTwoColumn': return 'grid';
    default: return 'col';
  }
}

/** Map CodexText style to V4 widget type. */
function textStyleToWidgetType(style) {
  switch (style) {
    case 'Title': return 'title';
    case 'Subtitle': return 'subtitle';
    default: return null; // Body or other → body widget
  }
}

/* ── Element metadata ────────────────────────────────────────── */

const ELEMENT_STATE_BY_BITS = ['Vacuum', 'Gas', 'Liquid', 'Solid'];
function normalizeElementState(raw) {
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return ELEMENT_STATE_BY_BITS[raw & 3] ?? 'Solid';
  }
  return 'Solid';
}

// C# exports temperatures in Kelvin. Convert to Celsius per schema.
function elementMeta(element) {
  const slug = normalizeWikiLink(element.id);
  const properties = { state: normalizeElementState(element.state) };
  for (const field of numericElementFields) {
    const val = element[field];
    if (!Number.isFinite(val)) continue;
    if (field === 'lowTemp') {
      if (val <= 0 && (!element.lowTempTransitionTarget || element.lowTempTransitionTarget === '0')) continue;
      properties[field] = Number((val - 273.15).toFixed(6));
    } else if (field === 'highTemp') {
      if (val >= 9999 && (!element.highTempTransitionTarget || element.highTempTransitionTarget === '0')) continue;
      properties[field] = Number((val - 273.15).toFixed(6));
    } else {
      properties[field] = val;
    }
  }
  for (const field of transitionFields) {
    const val = element[field];
    if (typeof val === 'string' && val && val !== '0') {
      properties[field] = val;
      const targetEl = elementById.get(val.toLowerCase());
      const localized = stripMarkup(targetEl?.localizedName ?? '');
      if (localized) properties[`${field}Name`] = localized;
    }
  }
  return { slug, category: 'elements', elementId: element.id, dlc: element.dlcId || undefined, element: properties };
}

/* ── Widget conversion ───────────────────────────────────────── */

/** Convert a single Mod-exported widget to V4 wiki widget(s). */
function convertWidget(widget) {
  if (!widget) return [];
  const { type, data } = widget;
  if (!data && type !== 'CodexDividerLine' && type !== 'CodexSpacer' && type !== 'CodexLargeSpacer'
    && type !== 'CodexContentLockedIndicator' && type !== 'CodexCritterLifecycleWidget') return [];

  switch (type) {
    case 'CodexText':
    case 'CodexTextWithTooltip': {
      const rawText = data?.text ?? '';
      const style = data?.style;
      const wType = textStyleToWidgetType(style);
      if (wType) {
        // Title or Subtitle → dedicated widget
        return [{ type: wType, data: { text: stripMarkup(rawText) } }];
      }
      // Body text → parse rich text
      const segments = parseRichText(rawText);
      if (!segments.length) return [];
      return [{ type: 'body', data: segments }];
    }

    case 'CodexImage': {
      const { icon, style } = iconToV4(data?.icon);
      if (!icon) return [];
      return [{ type: 'image', data: { src: icon, ...(style ? { style } : {}) } }];
    }

    case 'CodexLabelWithLargeIcon': {
      // Large link
      const { icon, style } = iconToV4(data?.icon?.icon);
      const linkId = data?.linkID;
      const labelText = stripMarkup(data?.label?.data?.text ?? '');
      return [{
        type: 'large-link',
        data: {
          link: resolveEntryLink(linkId),
          text: labelText,
          ...(icon ? { icon } : {}),
          ...(style ? { style } : {}),
        },
      }];
    }

    case 'CodexLabelWithIcon': {
      // Small link (non-indented)
      const { icon, style } = iconToV4(data?.icon?.icon);
      const linkId = data?.linkID ?? data?.label?.data?.linkID;
      const labelText = stripMarkup(data?.label?.data?.text ?? '');
      return [{
        type: 'small-link',
        data: {
          link: resolveEntryLink(linkId),
          icon: icon || '',
          text: labelText,
          ...(style ? { style } : {}),
        },
      }];
    }

    case 'CodexIndentedLabelWithIcon': {
      // Small link (indented)
      const { icon, style } = iconToV4(data?.icon?.icon);
      const linkId = data?.linkID;
      const labelText = stripMarkup(data?.label?.data?.text ?? '');
      return [{
        type: 'small-link',
        data: {
          link: resolveEntryLink(linkId),
          icon: icon || '',
          text: labelText,
          ...(style ? { style } : {}),
        },
      }];
    }

    case 'CodexDividerLine':
      return [{ type: 'divider' }];

    case 'CodexSpacer':
    case 'CodexLargeSpacer':
    case 'CodexContentLockedIndicator':
    case 'CodexCritterLifecycleWidget':
      // No visual representation
      return [];

    case 'CodexVideo': {
      const videoName = data?.videoName || data?.name || '';
      if (!videoName) return [];
      return [{ type: 'video', data: { src: videoName } }];
    }

    case 'CodexConversionPanel': {
      const fromItems = (data?.from ?? []).map(usage => convertConversionItem(usage?.item));
      const toItems = (data?.to ?? []).map(usage => convertConversionItem(usage?.item));
      const fab = data?.fabricator ? convertConversionItem(data.fabricator) : null;
      return [{
        type: 'conversion',
        data: { from: fromItems, fabricator: fab, to: toItems },
      }];
    }

    case 'CodexRecipePanel': {
      return convertRecipePanel(data);
    }

    case 'CodexTemperatureTransitionPanel': {
      return convertTemperatureTransition(data);
    }

    case 'CodexConfigurableConsumerRecipePanel': {
      return convertConsumerRecipe(data);
    }

    case 'CodexPreTitleLinks': {
      const links = data?.links ?? [];
      return links.map(link => {
        const { icon, style } = iconToV4(link?.icon);
        return {
          type: 'small-link',
          data: {
            link: resolveEntryLink(link.linkID),
            icon: icon || '',
            text: stripMarkup(link.text ?? ''),
            ...(style ? { style } : {}),
          },
        };
      });
    }

    case 'CodexCollapsibleHeader': {
      // Render as a subtitle + inner contents
      const results = [];
      if (data?.label) {
        results.push({ type: 'subtitle', data: { text: stripMarkup(data.label) } });
      }
      // Inner contents container
      const inner = data?.contents;
      if (inner?.widgets) {
        for (const w of inner.widgets) {
          results.push(...convertWidget(w));
        }
      }
      // Category items
      if (data?.items) {
        for (const item of data.items) {
          const { icon, style } = iconToV4(item?.icon);
          results.push({
            type: 'small-link',
            data: {
              link: resolveEntryLink(item?.linkID ?? item?.id),
              icon: icon || '',
              text: stripMarkup(item?.text ?? item?.id ?? ''),
              ...(style ? { style } : {}),
            },
          });
        }
      }
      return results;
    }

    case 'CodexElementCategoryList': {
      // Same as collapsible header
      return convertWidget({ ...widget, type: 'CodexCollapsibleHeader' });
    }

    default:
      // Unknown widget type, skip
      return [];
  }
}

function convertConversionItem(item) {
  if (!item) return { link: '', icon: '', name: '', style: '' };
  const { icon, style } = iconToV4(item.icon);
  const missingName = !item.text || item.text.startsWith('MISSING.STRINGS.');
  const entry = missingName ? entriesBySlug.get(normalizeWikiLink(item.linkID || item.id || '')) : null;
  const link = resolveEntryLink(item.linkID || entry?.id);
  return {
    ...(link ? { link } : {}),
    icon: icon || '',
    name: stripMarkup((missingName && (entry?.name || entry?.title)) || item.text || item.id || ''),
    ...(style ? { style } : {}),
    ...(item.formattedValue ? { value: item.formattedValue } : {}),
  };
}

function convertRecipePanel(data) {
  if (!data) return [];
  const recipe = data.complexRecipe;
  if (recipe) {
    const fromItems = (recipe.ingredients ?? []).map(ing => convertConversionItem(ing?.item));
    const toItems = (recipe.results ?? []).map(res => convertConversionItem(res?.item));
    const fab = data.fabricator ? convertConversionItem(data.fabricator) : null;
    return [{
      type: 'conversion',
      data: { from: fromItems, fabricator: fab, to: toItems },
    }];
  }
  const simpleRecipe = data.recipe;
  if (simpleRecipe) {
    const fromItems = (simpleRecipe.ingredients ?? []).map(ing => convertConversionItem(ing));
    const toItems = (simpleRecipe.results ?? []).map(res => convertConversionItem(res));
    return [{
      type: 'conversion',
      data: { from: fromItems, fabricator: null, to: toItems },
    }];
  }
  return [];
}

function convertTemperatureTransition(data) {
  if (!data) return [];
  const fromItems = (data.from ?? []).map(convertConversionItem);
  const toItems = (data.to ?? []).map(convertConversionItem);
  const { icon, style } = iconToV4(data.icon);
  const titleText = stripMarkup(data.title ?? data.text ?? '');
  const result = [{
    type: 'conversion',
    data: {
      from: fromItems,
      fabricator: {
        icon: icon || '',
        name: titleText,
        ...(style ? { style } : {}),
        ...(data.tooltip ? { value: stripMarkup(data.tooltip) } : {}),
      },
      to: toItems,
    },
  }];
  return result;
}

function convertConsumerRecipe(data) {
  if (!data) return [];
  const results = [];
  if (data.title) {
    results.push({ type: 'subtitle', data: { text: stripMarkup(data.title) } });
  }
  if (data.ingredients) {
    for (const ing of data.ingredients) {
      if (!ing?.alternatives) continue;
      const fromItems = ing.alternatives.map(alt => convertConversionItem(alt));
      results.push({
        type: 'conversion',
        data: { from: fromItems, fabricator: null, to: [] },
      });
    }
  }
  return results;
}

/* ── Build entries from Codex export ─────────────────────────── */

// Index elements by id (case-insensitive)
const activeElements = (codex.elements ?? []).filter(el => !el.isDisabled);
const elementById = new Map(activeElements.map(el => [el.id.toLowerCase(), el]));
const elementIds = new Set();

// Index entries for category tree navigation
const entriesById = new Map(codex.entries.map(e => [e.id, e]));

// Process each codex entry
for (const entry of codex.entries) {
  if (entry.disabled) continue; // Filter disabled entries

  const slug = normalizeWikiLink(entry.id);
  const rawName = entry.name ?? entry.title ?? entry.id;
  const title = stripMarkup(rawName);

  // Convert sections from contentContainers
  const sections = [];

  // Process main content containers
  for (const container of entry.contentContainers ?? []) {
    const layout = mapLayout(container.contentLayout);
    const widgets = [];
    for (const w of container.widgets ?? []) {
      widgets.push(...convertWidget(w));
    }
    if (widgets.length) sections.push({ layout, widgets });
  }

  // Process sub-entries: add their content after the main content
  for (const sub of entry.subEntries ?? []) {
    // Add sub-entry title
    const subTitle = stripMarkup(sub.name ?? sub.title ?? sub.id);
    const subSections = [];
    for (const container of sub.contentContainers ?? []) {
      const layout = mapLayout(container.contentLayout);
      const widgets = [];
      for (const w of container.widgets ?? []) {
        widgets.push(...convertWidget(w));
      }
      if (widgets.length) subSections.push({ layout, widgets });
    }
    if (subSections.length) sections.push(...subSections);
  }

  // Build metadata
  const category = (entry.category && entry.category.trim()) || 'other';
  const meta = { slug, category };
  const dlc = dlcLabel(entry);
  if (dlc) meta.dlc = dlc;

  // Check if this entry matches an element
  const element = elementById.get(slug) ?? elementById.get(entry.id.toLowerCase());
  if (element) {
    Object.assign(meta, elementMeta(element));
    elementIds.add(element.id);
  }

  // Build page
  const parentLink = entry.parentId ? `/entry/${encodeURIComponent(entry.parentId)}` : undefined;
  addPage(slug, {
    title,
    link: `/entry/${entry.id}`,
    ...(parentLink ? { parent: parentLink } : {}),
    sections,
    meta,
  });
}

// Add element pages for elements not covered by codex entries
for (const element of activeElements) {
  if (elementIds.has(element.id)) continue;
  const slug = normalizeWikiLink(element.id);
  if (pages.has(slug)) {
    // The codex entry already exists, just augment with element meta
    const page = pages.get(slug);
    if (page.meta) Object.assign(page.meta, elementMeta(element));
    elementIds.add(element.id);
    continue;
  }
  const title = stripMarkup(element.localizedName) || element.id;
  const section = {
    layout: 'col',
    widgets: [{ type: 'title', data: { text: title } }],
  };
  if (element.description) {
    const segments = parseRichText(element.description);
    if (segments.length) section.widgets.push({ type: 'body', data: segments });
  }
  const { icon, style } = iconToV4(element.icon);
  if (icon) {
    section.widgets.splice(1, 0, { type: 'image', data: { src: icon, ...(style ? { style } : {}) } });
  }
  addPage(slug, {
    title,
    link: `/entry/${element.id}`,
    sections: [section],
    meta: elementMeta(element),
  });
  elementIds.add(element.id);
}

/* ── Home page ───────────────────────────────────────────────── */

// Build home page from root-level category entries
if (!pages.has('home')) {
  const title = '缺氧百科';
  // Collect top-level categories
  const rootCategories = codex.entries.filter(e => !e.parentId && e.isCategory);
  const homeWidgets = rootCategories.map(cat => {
    const { icon, style } = iconToV4(cat.icon);
    return {
      type: 'large-link',
      data: {
        link: `/entry/${cat.id}`,
        text: stripMarkup(cat.name ?? cat.id),
        ...(icon ? { icon } : {}),
        ...(style ? { style } : {}),
      },
    };
  });
  // Also add non-category root entries as smaller links
  const rootEntries = codex.entries.filter(e => !e.parentId && !e.isCategory && !e.searchOnly);
  if (rootEntries.length) {
    homeWidgets.push({ type: 'divider' });
    for (const entry of rootEntries) {
      const { icon, style } = iconToV4(entry.icon);
      homeWidgets.push({
        type: 'small-link',
        data: {
          link: `/entry/${entry.id}`,
          icon: icon || '',
          text: stripMarkup(entry.name ?? entry.id),
          ...(style ? { style } : {}),
        },
      });
    }
  }
  addPage('home', {
    title,
    link: '/entry/home',
    sections: [
      { layout: 'col', widgets: [{ type: 'title', data: { text: title } }] },
      { layout: 'col', widgets: homeWidgets },
    ],
    meta: { slug: 'home', category: 'home' },
  });
}

/* ── Category entry pages with children links ────────────────── */

// For category entries, ensure their page has links to child entries
for (const entry of codex.entries) {
  if (!entry.isCategory || !entry.entriesInCategory?.length) continue;
  const slug = normalizeWikiLink(entry.id);
  const page = pages.get(slug);
  if (!page) continue;

  // Check if the page already has child links from contentContainers
  const hasLinks = page.sections.some(s =>
    s.widgets.some(w => w.type === 'large-link' || w.type === 'small-link' || w.type === 'grid'));

  if (!hasLinks) {
    // Add child entry links
    const childWidgets = [];
    for (const childId of entry.entriesInCategory) {
      const childEntry = entriesById.get(childId);
      if (!childEntry) continue;
      const { icon, style } = iconToV4(childEntry.icon);
      childWidgets.push({
        type: 'large-link',
        data: {
          link: `/entry/${childId}`,
          text: stripMarkup(childEntry.name ?? childEntry.title ?? childId),
          ...(icon ? { icon } : {}),
          ...(style ? { style } : {}),
        },
      });
    }
    if (childWidgets.length) {
      page.sections.push({ layout: 'col', widgets: childWidgets });
    }
  }
}

/* ── Collect icons and tinted PNGs for manifest ──────────────── */

const ordered = [...pages.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
for (const [slug, page] of ordered) {
  for (const { widgets } of page.sections) {
    for (const widget of widgets) {
      for (const { owner, imageKey, linkKey } of widgetReferences(widget)) {
        if (!imageKey || typeof owner[imageKey] !== 'string' || !owner[imageKey]) continue;
        const icon = owner[imageKey];
        const style = owner.style ?? '';
        const filename = basename(icon.split(/[?#]/, 1)[0]);
        if (/\.png$/i.test(filename) && /filter:\s*url\(\s*#colorMultiply-/i.test(style)) {
          tintedPngImages.add(filename);
        }
        const target = linkKey ? normalizeWikiLink(owner[linkKey] ?? '') : slug;
        if (target && !icons.has(target)) icons.set(target, { icon, style });
      }
    }
  }
}

/* ── Write output ────────────────────────────────────────────── */

const categoryCounts = new Map();
const search = ordered.map(([slug, page]) => {
  const { category, elementId } = page.meta;
  categoryCounts.set(category, (categoryCounts.get(category) ?? 0) + 1);
  return {
    slug, link: page.link, title: page.title, category,
    ...(icons.get(slug) ?? { icon: '', style: '' }),
    keywords: [...new Set([elementId, page.title, slug].filter(Boolean))],
  };
});

const generatedAt = new Date().toISOString();
const manifest = {
  schemaVersion: 4,
  buildVersion: generatedAt,
  gamePath: basename(v4ExportManifestPath),
  gameBuild: exportManifest.gameBuild,
  generatedAt,
  counts: { pages: pages.size, searchItems: search.length, elements: elementIds.size },
  imageBaseUrl,
  defaultImageExt: 'webp',
  tintedPngImages: [...tintedPngImages].sort(),
  categories: [...categoryCounts].sort().map(([id, count]) => ({ id, count })),
};

const pagesDir = join(wikiDir, 'pages');
await mkdir(pagesDir, { recursive: true });
for (const [slug, page] of ordered) await writeJson(join(pagesDir, slug + '.json'), page);
for (const path of await listFiles(pagesDir)) {
  if (path.endsWith('.json') && !pages.has(basename(path, '.json'))) await rm(path);
}
await writeJson(join(wikiDir, 'search-index.json'), search);
await writeJson(join(wikiDir, 'manifest.json'), manifest);
console.log(`Built ${pages.size} pages (${elementIds.size} elements) from V4 Mod export (${codex.entries.length} codex entries, ${codex.elements.length} elements). ${tintedPngImages.size} tinted PNGs.`);
