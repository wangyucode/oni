#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const readExport = (file) => JSON.parse(readFileSync(resolve(root, '.cache/oni-v4-export', file), 'utf8'));
const { buildings, duplicant } = readExport('calculator-data.json');
const { elements, entries } = readExport('codex-export.json');
const codexEntries = new Map(entries.map((entry) => [entry.id.toUpperCase(), entry]));
const elementMap = new Map(elements.map((element) => [element.id, element]));

// The calculator export contains tags, but does not list their members.
const inputVariants = {
  CombustibleLiquid: ['燃料', ['Petroleum', 'Ethanol', 'RefinedLipid']],
  Filter: ['过滤介质', ['Sand', 'Regolith']],
  BuildingWood: ['木料', ['WoodLog', 'PalmWood', 'FabricatedWood']],
  PlastifiableLiquid: ['塑料单体', ['Petroleum', 'SugarWater', 'NaturalResin']],
  Compostable: ['可堆肥物', ['ToxicSand', 'SnailShell']],
};

const variantItems = { SnailShell: { text: '缓螺壳', icon: { file: 'snail_lime_shell_0_ui_False.webp' } } };

// These power ratings come from transformers or a critter proxy.
const excludedBuildings = new Set(['PowerTransformer', 'PowerTransformerSmall', 'StaterpillarGenerator']);
const resources = {
  __power__: { id: '__power__', name: '电力', kind: 'power' },
  __calories__: { id: '__calories__', name: '食物', kind: 'kcal' },
  __heat__: { id: '__heat__', name: '热量', kind: 'heat' },
};
const nodes = [];
const categoryIcons = { building: {} };
const storyBuildings = new Set(['MassiveHeatSink', 'MegaBrainTank']);
const imagesDir = resolve(root, 'dist-v4/images');

function resolveIcon(icon) {
  if (!icon || existsSync(resolve(imagesDir, icon.file))) return icon ?? undefined;
  const webp = icon.file.replace(/\.(?:png|jpe?g)$/i, '.webp');
  return existsSync(resolve(imagesDir, webp)) ? { ...icon, file: webp } : icon;
}
const phaseByName = { Solid: 'solid', Liquid: 'liquid', Gas: 'gas' };
const phaseByStateBits = [undefined, 'gas', 'liquid', 'solid'];
const cleanName = (name) => name?.replace(/<[^>]+>/g, '').trim();
const roundRate = (rate) => Math.round(rate * 1000) / 1000;

function registerResource(id, item) {
  if (!resources[id]) {
    const element = elementMap.get(id);
    const state = element?.state;
    resources[id] = {
      id,
      name: cleanName(element?.localizedName || item?.text) || id,
      kind: 'mass',
      phase: typeof state === 'number' ? phaseByStateBits[state & 3] : phaseByName[state],
      icon: resolveIcon(element?.icon ?? item?.icon),
    };
  }
  return resources[id].name;
}

for (const building of buildings) {
  const { elementConverter: converter, energyGenerator: generator, elementConsumer: consumer } = building;
  if (excludedBuildings.has(building.id)) continue;

  const flows = {};
  const taggedInputs = new Map();

  function addMass(id, kgPerSecond, item, input = false) {
    const rate = roundRate(kgPerSecond * 1000);
    if (!id || !Number.isFinite(rate) || !rate) return;
    if (input && Object.hasOwn(inputVariants, id)) {
      taggedInputs.set(id, (taggedInputs.get(id) ?? 0) + rate);
      return;
    }
    registerResource(id, item);
    flows[id] = (flows[id] ?? 0) + rate;
  }

  for (const input of converter?.consumedElements ?? []) {
    addMass(input.tag, -input.MassConsumptionRate, input.item, true);
  }
  for (const output of converter?.outputElements ?? []) {
    addMass(output.elementHash, output.massGenerationRate, output.item);
  }
  // AllGas/AllLiquid consumers use Vacuum as a placeholder when moving fluid.
  if (!converter && consumer && consumer.elementToConsume !== 'Vacuum') {
    addMass(consumer.elementToConsume, -consumer.consumptionRate, consumer.item, true);
  }
  for (const input of generator?.inputs ?? []) {
    addMass(input.tag, -input.consumptionRate, input.material, true);
  }
  for (const output of generator?.outputs ?? []) {
    if (output) addMass(output.element, output.creationRate, output.material);
  }

  const generation = building.RequiresPowerOutput ? (building.powerGeneration ?? 0) : 0;
  if (!Object.values(flows).some(Boolean) && !taggedInputs.size && !generation) continue;

  const power = generation - (building.powerConsumption ?? 0);
  const heat = roundRate((building.selfHeat ?? 0) + (building.exhaustHeat ?? 0));
  if (power) flows.__power__ = power;
  if (heat) flows.__heat__ = heat;

  const variants = [];
  for (const [tag, rate] of taggedInputs) {
    const [label, [defaultId, ...alternatives]] = inputVariants[tag];
    flows[defaultId] = (flows[defaultId] ?? 0) + rate;
    variants.push({
      key: tag,
      label,
      options: [
        { key: defaultId, label: registerResource(defaultId), deltaFlows: {} },
        ...alternatives.map((id) => ({
          key: id,
          label: registerResource(id, variantItems[id]),
          deltaFlows: { [defaultId]: -rate, [id]: rate },
        })),
      ],
    });
  }

  const entry = codexEntries.get(building.id.toUpperCase());
  const categoryEntry = codexEntries.get(entry?.parentId?.toUpperCase());
  // These two non-buildable story structures have no building category in the codex.
  const subCategory = storyBuildings.has(building.id) ? '故事特质' : cleanName(categoryEntry?.name);
  if ((!storyBuildings.has(building.id) && categoryEntry?.parentId !== 'BUILDINGS') || !subCategory) {
    throw new Error(`建筑缺少百科分类：${building.id}`);
  }

  const categoryIcon = resolveIcon(storyBuildings.has(building.id) ? codexEntries.get('STORYTRAITS')?.icon : categoryEntry?.icon);
  if (!categoryIcon || !existsSync(resolve(imagesDir, categoryIcon.file))) {
    throw new Error(`建筑分类缺少图标：${subCategory}`);
  }
  categoryIcons.building[subCategory] = categoryIcon;

  nodes.push({
    id: `building:${building.id}`,
    subCategory,
    category: 'building',
    name: cleanName(building.name),
    dlc: building.dlc?.requiredDlcIds ?? [],
    icon: resolveIcon(building.icon),
    flows,
    variants: variants.length ? variants : undefined,
  });
}

const duplicantIcon = resolveIcon(codexEntries.get('DUPLICANTS')?.icon)?.file;
if (!duplicantIcon || !existsSync(resolve(imagesDir, duplicantIcon))) {
  throw new Error(`缺少复制人图标：${duplicantIcon}`);
}
registerResource('Oxygen');
registerResource('CarbonDioxide');
nodes.unshift({
  id: 'duplicant:standard',
  category: 'duplicant',
  subCategory: '标准复制人',
  name: '复制人',
  dlc: [],
  icon: { file: duplicantIcon },
  flows: {
    Oxygen: -duplicant.oxygenUsedPerSecond * 1000,
    CarbonDioxide: duplicant.oxygenUsedPerSecond * duplicant.oxygenToCo2Conversion * 1000,
    __calories__: -Math.abs(duplicant.caloriesBurnedPerSecond) / 1000,
    __heat__: roundRate(duplicant.heatKilowatts),
  },
});

const outDir = resolve(root, 'dist-v4/calculator');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'nodes.json'), JSON.stringify({
  schemaVersion: 4,
  buildVersion: new Date().toISOString(),
  resources,
  categoryIcons,
  nodes,
}));

const multiModeCount = nodes.filter((node) => node.variants).length;
console.log(`单模式建筑 ${nodes.length - multiModeCount - 1}，多模式建筑 ${multiModeCount}，复制人 1，资源总数 ${Object.keys(resources).length}`);

const categoryCounts = nodes.filter((node) => node.category === 'building').reduce((counts, node) => {
  counts[node.subCategory] = (counts[node.subCategory] ?? 0) + 1;
  return counts;
}, {});
console.log('建筑分类：', categoryCounts);
