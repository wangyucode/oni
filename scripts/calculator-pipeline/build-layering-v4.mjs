import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const exportData = JSON.parse(await readFile('.cache/oni-v4-export/codex-export.json', 'utf8'));
const images = new Set(await readdir('dist-v4/images'));
const states = ['Vacuum', 'Gas', 'Liquid', 'Solid'];
const layers = { Liquid: [], Gas: [] };
for (const element of exportData.elements) {
  const state = typeof element.state === 'number' ? states[element.state & 3] : element.state;
  if (element.disabled === true || (state !== 'Liquid' && state !== 'Gas')) continue;
  if (![element.molarMass, element.lowTemp, element.highTemp].every(Number.isFinite) || !/^[\da-f]{6}/i.test(element.uiColourHex)) {
    throw new Error(`Invalid layering data for ${element.id}`);
  }
  const iconName = element.icon?.file;
  const webpName = iconName?.replace(/\.[^.]+$/, '.webp');
  const icon = images.has(webpName) ? webpName : images.has(iconName) ? iconName : undefined;
  layers[state].push({
    id: element.id,
    name: element.localizedName.replace(/<[^>]*>/g, ''),
    state,
    molarMass: element.molarMass,
    color: `#${element.uiColourHex.slice(0, 6).toUpperCase()}`,
    lowTempC: Math.round((element.lowTemp - 273.15) * 10) / 10,
    highTempC: Math.round((element.highTemp - 273.15) * 10) / 10,
    dlcId: element.dlcId,
    ...(icon ? { icon } : {}),
  });
}
for (const list of Object.values(layers)) list.sort((a, b) => a.molarMass - b.molarMass);
await mkdir('dist-v4/calculator', { recursive: true });
await writeFile('dist-v4/calculator/layering.json', JSON.stringify({ schemaVersion: 4, buildVersion: new Date().toISOString(), liquids: layers.Liquid, gases: layers.Gas }, null, 2) + '\n');
console.log(`生成液体 ${layers.Liquid.length} 条，气体 ${layers.Gas.length} 条`);
