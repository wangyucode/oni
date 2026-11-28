import { normalizeWikiLink, resolveWikiImageUrl, WIKI_V4_BASE_PATH } from '../../../src/types/wiki-url.mjs';

export { normalizeWikiLink, resolveWikiImageUrl, WIKI_V4_BASE_PATH };
export const imageBaseUrl = `${WIKI_V4_BASE_PATH}/images/`;
export const numericElementFields = [
  'specificHeatCapacity', 'thermalConductivity', 'lowTemp', 'highTemp', 'molarMass',
];
export const transitionFields = ['lowTempTransitionTarget', 'highTempTransitionTarget'];

export function isSlug(value) {
  return typeof value === 'string' && value !== '' && value !== '.' && value !== '..'
    && !/[/\\?#\x00-\x1f\x7f]/.test(value) && value === normalizeWikiLink(value);
}

export function isEntryLink(value) {
  return typeof value === 'string' && /^\/entry\/[^/?#]+(?:[?#].*)?$/i.test(value)
    && isSlug(normalizeWikiLink(value));
}

// Yield image and navigation fields shared by legacy widgets and search records.
export function* widgetReferences(widget) {
  switch (widget.type) {
    case 'image':
      yield { owner: widget.data, imageKey: 'src' };
      break;
    case 'small-link':
    case 'large-link':
      yield { owner: widget.data, imageKey: 'icon', linkKey: 'link' };
      break;
    case 'body':
      for (const segment of widget.data) yield { owner: segment.data, linkKey: 'link' };
      break;
    case 'grid':
      for (const item of widget.data.items) yield { owner: item, imageKey: 'icon', linkKey: 'link' };
      break;
    case 'conversion': {
      const { from, fabricator, to } = widget.data;
      for (const item of [...from, fabricator, ...to]) {
        if (item !== null) yield { owner: item, imageKey: 'icon', linkKey: 'link' };
      }
      break;
    }
  }
}
