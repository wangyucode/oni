#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
repo="$(cd ../.. && pwd)"
managed="${ONI_MANAGED:-$HOME/Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app/Contents/Resources/Data/Managed}"
mods="$HOME/Library/Application Support/unity.Klei.Oxygen Not Included/mods"

"$HOME/.dotnet/dotnet" build OniWikiExporter.csproj -c Release -t:Rebuild -p:OniManaged="$managed"
node --input-type=module - "$mods" "$repo/.cache/oni-v4-export" <<'JS'
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const [modsDir, outputDir] = process.argv.slice(2);
const id = 'OniWikiExporter';
const staticID = 'OniV4.WikiExporter';
const title = 'ONI V4 Wiki Exporter';
const dbPath = join(modsDir, 'mods.json');
let db;
try {
  db = JSON.parse(readFileSync(dbPath, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  db = { version: 1, mods: [], mod_load_in_progress: false };
}
if (!Array.isArray(db?.mods)) throw new Error('Invalid mods.json: expected a mods array');
let mod = db.mods.find(item => item?.label?.distribution_platform === 0 && item.label.id === id);
if (mod?.staticID && mod.staticID !== staticID && mod.staticID !== id + '.Local') {
  throw new Error('The local OniWikiExporter folder is registered to another mod');
}
if (!mod) {
  mod = { label: { distribution_platform: 0, id, title, version: 0 },
    status: 1, enabled: false, crash_count: 0, reinstall_path: null };
  db.mods.push(mod);
}
mod.staticID = staticID;
mod.crash_count = 0;
mod.enabledForDlc = [...new Set([...(mod.enabledForDlc ?? []), '', 'EXPANSION1_ID'])];
db.mod_load_in_progress = false;

const destination = join(modsDir, 'Local', id);
mkdirSync(destination, { recursive: true });
copyFileSync('bin/Release/net471/OniWikiExporter.dll', join(destination, 'OniWikiExporter.dll'));
for (const file of ['mod.yaml', 'mod_info.yaml']) copyFileSync(file, join(destination, file));
function writeJson(path, value) {
  const temp = path + '.' + randomUUID() + '.tmp';
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
  renameSync(temp, path);
}
writeJson(join(destination, 'export_config.json'), { outputDir });
writeJson(dbPath, db);
console.log('Installed ' + destination);
JS

if [[ "${1:-}" == "--export" ]]; then
  manifest="$repo/.cache/oni-v4-export/export-manifest.json"
  before=$(stat -f %m "$manifest" 2>/dev/null || echo 0)
  touch "$mods/Local/OniWikiExporter/auto_export.flag"
  open "steam://rungameid/457140"
  echo "Launched ONI via Steam for auto-export..."
  for _ in $(seq 1 120); do
    after=$(stat -f %m "$manifest" 2>/dev/null || echo 0)
    if [[ "$after" != "$before" ]]; then
      echo "Export completed: $manifest"
      for _ in $(seq 1 20); do
        pgrep -x "Oxygen Not Included" >/dev/null 2>&1 || exit 0
        sleep 1
      done
      exit 0
    fi
    sleep 1
  done
  echo "Timed out waiting for ONI export" >&2
  exit 1
fi
