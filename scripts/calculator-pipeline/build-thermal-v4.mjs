import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';

const codex = JSON.parse(await readFile('.cache/oni-v4-export/codex-export.json', 'utf8'));
const calculator = JSON.parse(await readFile('.cache/oni-v4-export/calculator-data.json', 'utf8'));
const images = new Set(await readdir('dist-v4/images'));
const ELEMENT_STATE_BY_BITS = ['Vacuum', 'Gas', 'Liquid', 'Solid'];
const clean = (value) => value.replace(/<[^>]*>/g, '');
const iconFile = (icon) => {
  const file = icon?.file;
  const webp = file?.replace(/\.[^.]+$/, '.webp');
  return images.has(webp) ? webp : images.has(file) ? file : null;
};
const elements = codex.elements.flatMap((element) => {
  const state = typeof element.state === 'number' ? ELEMENT_STATE_BY_BITS[element.state & 3] : element.state;
  if (element.disabled || !['Solid', 'Liquid', 'Gas'].includes(state)) return [];
  if (![element.specificHeatCapacity, element.thermalConductivity, element.lowTemp, element.highTemp].every(Number.isFinite) || !/^[\da-f]{6}/i.test(element.uiColourHex)) throw new Error(`Invalid element: ${element.id}`);
  return [{ id: element.id, name: clean(element.localizedName), state, shc: element.specificHeatCapacity, tc: element.thermalConductivity, lowTempC: Math.round((element.lowTemp - 273.15) * 100) / 100, highTempC: Math.round((element.highTemp - 273.15) * 100) / 100, color: `#${element.uiColourHex.slice(0, 6).toUpperCase()}`, icon: iconFile(element.icon), tintHex: element.icon?.tintHex ?? null }];
});
const buildings = Object.fromEntries(['LiquidConditioner', 'SteamTurbine2'].map((id) => {
  const b = calculator.buildings.find((item) => item.id === id);
  if (!b) throw new Error(`Missing building: ${id}`);
  return [id, { id, name: clean(b.name), powerConsumption: b.powerConsumption, powerGeneration: b.powerGeneration, icon: iconFile(b.icon) }];
}));
const steam = elements.find((element) => element.id === 'Steam');
if (!steam) throw new Error('Missing steam');
// LiquidConditionerConfig, SteamTurbineConfig2, SteamTurbine and GameClock game source.
const constants = { coolingDeltaC: 14, maxLiquidFlow: 10, maxSteamFlow: 2, minSteamTempC: 125, outputWaterTempC: 95, idealSteamTempC: 200, steamShc: steam.shc, turbineSelfHeatFraction: 0.1, turbineActiveHeat: 4, secondsPerCycle: 600 };
const coolantIds = ['Water', 'DirtyWater', 'SaltWater', 'Petroleum', 'CrudeOil', 'Ethanol', 'SuperCoolant', 'NuclearWaste', 'SugarWater'].filter((id) => elements.some((element) => element.id === id && element.state === 'Liquid'));
await mkdir('dist-v4/calculator', { recursive: true });
await writeFile('dist-v4/calculator/thermal.json', JSON.stringify({ schemaVersion: 4, buildVersion: new Date().toISOString(), elements, coolantIds, buildings, constants }, null, 2) + '\n');
console.log(`生成元素 ${elements.length} 条，常用冷却液 ${coolantIds.length} 条`);
