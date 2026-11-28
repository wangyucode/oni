export const WIKI_V4_BASE_PATH = '/upload/oni/v4';

/** @param {string} link */
export function normalizeWikiLink(link) {
  const path = link.trim().split(/[?#]/, 1)[0].replace(/\/+$/, '');
  const name = path.slice(path.lastIndexOf('/') + 1);
  let decoded = name;
  try {
    decoded = decodeURIComponent(name);
  } catch {
    // Leave invalid percent escapes intact for the caller to validate.
  }
  return decoded.normalize('NFC').toLowerCase();
}

export function resolveWikiImageUrl(
  originBase,
  rawIconPath,
  manifest,
) {
  if (!rawIconPath) return '';
  const [, path, suffix] = /^([^?#]*)(.*)$/.exec(rawIconPath) ?? [];
  if (!path) return rawIconPath;
  if (!path.startsWith('/images/') && !path.startsWith(`${WIKI_V4_BASE_PATH}/images/`)) {
    return rawIconPath;
  }
  const base = `${WIKI_V4_BASE_PATH}/images`;
  const relativePath = path.slice(path.startsWith(base) ? base.length + 1 : '/images/'.length);
  const filename = relativePath.slice(relativePath.lastIndexOf('/') + 1);
  const asset = manifest?.defaultImageExt === 'webp' && !manifest.tintedPngImages.includes(filename)
    ? relativePath.replace(/\.(?:png|jpe?g)$/i, '.webp')
    : relativePath;
  return `${originBase.replace(/\/+$/, '')}${base}/${asset}${suffix}`;
}
