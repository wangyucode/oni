import { mkdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { extractPath, gamePath, workDir } from './lib/paths.mjs';
import { listFiles, parseYaml, writeJson } from './lib/io.mjs';

function cleanText(text) {
  return text.replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:link|style|color|size|b|i|u|s|sprite|align|font|mark|indent|voffset|nobr|sub|sup|smallcaps|alpha|uppercase|lowercase)(?=[\s=>\/])[^>]*>/gi, '')
    .trim();
}

function parsePo(text) {
  const translations = Object.create(null);
  let entry = {};
  let field;
  function save() {
    if (entry.msgid && entry.msgstr) {
      translations[entry.msgctxt || entry.msgid] = cleanText(entry.msgstr);
    }
    entry = {};
    field = undefined;
  }
  for (const line of text.split(/\r?\n/)) {
    const start = /^(msgctxt|msgid|msgstr(?:\[0\])?|msgid_plural|msgstr\[\d+\])\s+(".*")$/.exec(line);
    if (start) {
      const [, key, value] = start;
      if (key === 'msgctxt' || (key === 'msgid' && 'msgid' in entry)) save();
      field = key === 'msgstr[0]' ? 'msgstr' : key;
      entry[field] = JSON.parse(value);
    } else if (field && /^".*"$/.test(line)) {
      entry[field] += JSON.parse(line);
    } else if (!line.trim()) {
      save();
    }
  }
  save();
  return translations;
}

const assets = join(gamePath, 'StreamingAssets');
const translations = parsePo(await readFile(join(assets, 'strings/strings_preinstalled_zh_klei.po'), 'utf8'));
const roots = [assets, ...['dlc3', 'dlc4', 'dlc5'].map(dlc => join(assets, 'dlc', dlc))];
const elementsById = new Map();
const entries = [];
const categories = Object.create(null);

for (const directory of roots) {
  const dlc = directory === assets ? undefined : relative(join(assets, 'dlc'), directory);
  const elementDir = join(directory, 'elements');
  const elementFiles = directory === assets
    ? ['solid', 'liquid', 'gas', 'special'].map(state => join(elementDir, state + '.yaml'))
    : (await listFiles(elementDir)).filter(file => /\.ya?ml$/i.test(file));
  for (const file of elementFiles) {
    for (const { elementId: id, dlcId, ...properties } of parseYaml(await readFile(file, 'utf8')).elements) {
      elementsById.set(id, {
        ...properties, id,
        localizedName: translations[properties.localizationID] || id,
        dlc: dlcId || dlc,
      });
    }
  }

  const codexDir = join(directory, 'codex');
  for (const file of await listFiles(codexDir, true)) {
    if (!/\.ya?ml$/i.test(file)) continue;
    const path = relative(codexDir, file);
    const category = path.includes('/') ? path.split('/')[0] : 'root';
    // Codex bodies use game-specific YAML tags. Only read the top-level ID.
    const idField = /^id:[ \t]*([^\r\n]+)$/m.exec(await readFile(file, 'utf8'));
    const id = idField ? parseYaml(`id: ${idField[1]}`).id : null;
    entries.push({ id: String(id ?? path.split('/').pop().replace(/\.ya?ml$/i, '')), category, path, dlc });
    categories[category] = (categories[category] ?? 0) + 1;
  }
}

let gameBuild = null;
try {
  const steamManifest = await readFile(join(gamePath, '../../../../../../appmanifest_457140.acf'), 'utf8');
  gameBuild = /"buildid"\s+"([^"]+)"/.exec(steamManifest)?.[1] ?? null;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const elements = [...elementsById.values()];
await mkdir(workDir, { recursive: true });
await writeJson(extractPath, {
  gamePath, gameBuild, translations, elements,
  codex: { count: entries.length, categories, entries },
});
console.log(`Extracted ${Object.keys(translations).length} Chinese strings, ${elements.length} elements and ${entries.length} codex files.`);
