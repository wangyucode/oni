import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { basename, join, resolve } from 'node:path';
import { wikiDir, workDir } from './lib/paths.mjs';
import { listFiles, readJson } from './lib/io.mjs';

const args = process.argv.slice(2);
if (args.length > 2) throw new Error('Usage: diff-v4.mjs [previous-wiki-dir] [current-wiki-dir]');
const [previousDir = join(workDir, 'previous/wiki'), currentDir = wikiDir] = args;

async function readPages(directory) {
  const root = resolve(directory);
  const wiki = existsSync(join(root, 'wiki', 'manifest.json')) ? join(root, 'wiki') : root;
  const manifest = await readJson(join(wiki, 'manifest.json'));
  if (manifest.schemaVersion !== 4) throw new Error(`Expected V4 manifest in ${wiki}`);
  const pages = new Map();
  for (const file of await listFiles(join(wiki, 'pages'))) {
    if (file.endsWith('.json')) pages.set(basename(file, '.json'), await readJson(file));
  }
  if (pages.size !== manifest.counts.pages) throw new Error(`Page count mismatch in ${wiki}`);
  return pages;
}

function display(value) {
  return value === undefined ? '(unset)' : JSON.stringify(value);
}

const [previous, current] = await Promise.all([readPages(previousDir), readPages(currentDir)]);
const totals = { added: 0, removed: 0, modified: 0 };
for (const slug of [...new Set([...previous.keys(), ...current.keys()])].sort()) {
  const before = previous.get(slug);
  const after = current.get(slug);
  if (!before) {
    totals.added++;
    console.log(`+ ${slug}`);
  } else if (!after) {
    totals.removed++;
    console.log(`- ${slug}`);
  } else if (!isDeepStrictEqual(before, after)) {
    totals.modified++;
    console.log(`~ ${slug}`);
    const oldElement = before.meta?.element ?? {};
    const newElement = after.meta?.element ?? {};
    for (const key of [...new Set([...Object.keys(oldElement), ...Object.keys(newElement)])].sort()) {
      if (!isDeepStrictEqual(oldElement[key], newElement[key])) {
        console.log(`  element.${key}: ${display(oldElement[key])} -> ${display(newElement[key])}`);
      }
    }
  }
}
console.log(`${totals.added} added, ${totals.removed} removed, ${totals.modified} modified.`);
