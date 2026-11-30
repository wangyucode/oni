import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';

const calc = JSON.parse(await readFile('.cache/oni-v4-export/calculator-data.json', 'utf8'));
const codex = JSON.parse(await readFile('.cache/oni-v4-export/codex-export.json', 'utf8'));
const images = new Set(await readdir('dist-v4/images'));
const clean = (value) => value.replace(/<[^>]*>/g, '');
const icon = (value) => {
  const file = value?.file;
  const stem = file?.replace(/\.[^.]+$/, '');
  const match = [stem && `${stem}.webp`, stem && `${stem}.png`].find((name) => images.has(name));
  if (!match) throw new Error(`Missing icon: ${file}`);
  return { file: match, tintHex: value.tintHex ?? null };
};
const states = ['Vacuum', 'Gas', 'Liquid', 'Solid'];
const elementFor = (id) => {
  const element = codex.elements.find((item) => item.id === id);
  if (!element || ![element.specificHeatCapacity, element.lowTemp, element.highTemp].every(Number.isFinite)) throw new Error(`Missing element data: ${id}`);
  return { id, name: clean(element.localizedName), shc: element.specificHeatCapacity, lowTempC: element.lowTemp - 273.15, highTempC: element.highTemp - 273.15, state: typeof element.state === 'number' ? states[element.state & 3] : element.state, icon: icon(element.icon) };
};
const building = (id) => {
  const item = calc.buildings.find((entry) => entry.id === id);
  if (!item) throw new Error(`Missing building: ${id}`);
  return { id, name: clean(item.name), icon: icon(item.icon) };
};
const geysers = calc.geysers.map((item, index) => ({
  id: item.id, key: `${item.prefabId}-${index}`, name: clean(item.name), category: item.shape, temperatureC: item.temperature - 273.15, maxPressure: item.maxPressure,
  icon: icon(item.icon), element: elementFor(item.element),
  minRatePerCycle: item.minRatePerCycle, maxRatePerCycle: item.maxRatePerCycle,
  minIterationLength: item.minIterationLength, maxIterationLength: item.maxIterationLength,
  minIterationPercent: item.minIterationPercent, maxIterationPercent: item.maxIterationPercent,
  minYearLength: item.minYearLength, maxYearLength: item.maxYearLength,
  minYearPercent: item.minYearPercent, maxYearPercent: item.maxYearPercent,
  requiredDlcIds: item.requiredDlcIds, forbiddenDlcIds: item.forbiddenDlcIds,
}));
// Capacities and turbine parameters: LiquidReservoirConfig, GasReservoirConfig,
// SteamTurbineConfig2 and SteamTurbine. Steam SHC comes from the element export.
const constants = {
  secondsPerCycle: 600,
  liquidReservoir: { ...building('LiquidReservoir'), capacityKg: 5000 },
  gasReservoir: { ...building('GasReservoir'), capacityKg: 1000 },
  steamTurbine: { ...building('SteamTurbine2'), maxSteamKgPerSecond: 2, minTemperatureC: 125, outputTemperatureC: 95, idealTemperatureC: 200, maxWatts: 850, steamShc: elementFor('Steam').shc },
};
await mkdir('dist-v4/calculator', { recursive: true });
await writeFile('dist-v4/calculator/geyser.json', JSON.stringify({ schemaVersion: 4, buildVersion: new Date().toISOString(), geysers, constants }, null, 2) + '\n');
console.log(`生成间歇泉 ${geysers.length} 条`);
