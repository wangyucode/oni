import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';

const { rockets } = JSON.parse(await readFile('.cache/oni-v4-export/calculator-data.json', 'utf8'));
const { elements } = JSON.parse(await readFile('.cache/oni-v4-export/codex-export.json', 'utf8'));
const images = new Set(await readdir('dist-v4/images'));
const iconNames = {
  SteamEngine: 'rocket_steam_engine', KeroseneEngine: 'rocket_petroleum_engine', HydrogenEngine: 'rocket_hydrogen_engine',
  LiquidFuelTank: 'rocket_liquid_fuel_tank', OxidizerTank: 'rocket_oxidizer_tank', OxidizerTankLiquid: 'rocket_oxidizer_tank_liquid',
  SolidBooster: 'rocket_solid_booster', CommandModule: 'rocket_command_module', ResearchModule: 'rocket_research_module',
  CargoBay: 'rocket_storage_solid', LiquidCargoBay: 'rocket_storage_liquid', GasCargoBay: 'rocket_storage_gas',
  SpecialCargoBay: 'rocket_storage_live', TouristModule: 'rocket_tourist',
};
const clean = (name) => name.replace(/<[^>]*>/g, '');
function checkIcon(file) {
  if (!file || file === 'unknown.png' || !images.has(file)) throw new Error(`图标不存在: ${file}`);
  return file;
}
function part(item) {
  const file = iconNames[item.prefabId] && `${iconNames[item.prefabId]}_0_ui_False.webp`;
  return { ...item, name: clean(item.name), icon: { file: checkIcon(file), tintHex: null } };
}
function element(tag) {
  const item = elements.find((entry) => entry.id === tag);
  if (!item) throw new Error(`元素不存在: ${tag}`);
  const webp = item.icon.file.replace(/\.[^.]+$/, '.webp');
  return { tag, name: clean(item.localizedName), icon: { ...item.icon, file: checkIcon(images.has(webp) ? webp : item.icon.file) } };
}
const data = {
  schemaVersion: 4, buildVersion: new Date().toISOString(),
  engines: rockets.engines.map(part), tanks: rockets.tanks.map(part), booster: part(rockets.booster),
  modules: rockets.modules.map(part), oxidizers: rockets.oxidizers.map((item) => ({ ...element(item.tag), efficiency: item.efficiency })),
  constants: rockets.constants, fuels: [...new Set(rockets.engines.map((item) => item.fuelTag))].map(element),
};
await mkdir('dist-v4/calculator', { recursive: true });
await writeFile('dist-v4/calculator/rocket.json', JSON.stringify(data, null, 2) + '\n');
console.log(`生成火箭数据：${data.engines.length} 种引擎，${data.modules.length} 种舱体`);
