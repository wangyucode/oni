#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const readExport = (file) => JSON.parse(readFileSync(resolve(root, '.cache/oni-v4-export', file), 'utf8'));
const { buildings, complexRecipes, foods, duplicant, plants, critters, difficulty, plantBuffs, critterMechanics } = readExport('calculator-data.json');
const foodMap = new Map(foods.map((food) => [food.id, food]));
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
const excludedBuildings = new Set(['PowerTransformer', 'PowerTransformerSmall', 'StaterpillarGenerator', 'Shower', 'GourmetCookingStation', 'Smoker']);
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
  if (!icon) return undefined;
  const webp = icon.file.replace(/\.(?:png|jpe?g)$/i, '.webp');
  if (existsSync(resolve(imagesDir, webp))) return { ...icon, file: webp };
  return existsSync(resolve(imagesDir, icon.file)) ? icon : undefined;
}
const phaseByName = { Solid: 'solid', Liquid: 'liquid', Gas: 'gas' };
const phaseByStateBits = [undefined, 'gas', 'liquid', 'solid'];
const cleanName = (name) => name?.replace(/<[^>]+>/g, '').trim();
const roundRate = (rate) => Math.round(rate * 1000) / 1000;

function registerResource(id, item, defaultKind = 'mass') {
  if (!resources[id]) {
    const element = elementMap.get(id);
    const state = element?.state;
    resources[id] = {
      id,
      name: cleanName(element?.localizedName || item?.text) || id,
      kind: element ? 'mass' : /(?:千克|克)(?:\/|$)/.test(item?.formattedValue ?? '') ? 'mass' : /(?:单位|千卡|生长进度)/.test(item?.formattedValue ?? '') ? 'count' : defaultKind,
      phase: typeof state === 'number' ? phaseByStateBits[state & 3] : phaseByName[state],
      icon: resolveIcon(element?.icon ?? item?.icon),
    };
  }
  const food = foodMap.get(id);
  if (food?.canEatDirectly && food.caloriesPerUnit > 0) resources[id].caloriesPerUnit = food.caloriesPerUnit;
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
  categoryIcons.building[subCategory] = categoryIcon;
}

// Walk nested collapsible panels as well as ordinary codex containers.
function widgets(value, type, result = []) {
  if (!value || typeof value !== 'object') return result;
  if (value.type === type) result.push(value.data);
  for (const child of Object.values(value)) widgets(child, type, result);
  return result;
}

function addFlow(flows, id, rate) {
  if (id && Number.isFinite(rate) && rate) flows[id] = (flows[id] ?? 0) + rate;
}

function panelFlows(panel) {
  const flows = {};
  for (const [side, sign] of [['from', -1], ['to', 1]]) {
    for (const { continuous, item } of panel[side] ?? []) {
      if (!continuous || !item?.id || !Number.isFinite(item.amount)) continue;
      registerResource(item.id, item, 'count');
      addFlow(flows, item.id, sign * item.amount * (resources[item.id].kind === 'mass' ? 1000 : 1));
    }
  }
  return flows;
}

function difference(target, base) {
  const result = {};
  for (const id of new Set([...Object.keys(base), ...Object.keys(target)])) {
    const delta = (target[id] ?? 0) - (base[id] ?? 0);
    if (delta) result[id] = delta;
  }
  return result;
}

const cookingIds = ['MicrobeMusher', 'CookingStation', 'GourmetCookingStation', 'Deepfryer', 'Smoker', 'SushiBar', 'EggCracker'];
const cookingGroups = new Map();
for (const recipe of complexRecipes) for (const fabricator of recipe.fabricators ?? []) {
  if (!cookingIds.includes(fabricator) || !recipe.time || !recipe.results?.length) continue;
  const key = fabricator === 'EggCracker' ? fabricator : `${fabricator}:${recipe.results[0].material}`;
  if (!cookingGroups.has(key)) cookingGroups.set(key, []);
  cookingGroups.get(key).push(recipe);
}
for (const [key, recipes] of cookingGroups) {
  const fabricator = key.split(':')[0];
  const building = buildings.find(({ id }) => id === fabricator);
  if (!building) continue;
  const continuous = {};
  addFlow(continuous, '__power__', -(building.powerConsumption ?? 0));
  addFlow(continuous, '__heat__', (building.selfHeat ?? 0) + (building.exhaustHeat ?? 0));
  for (const input of building.elementConverter?.consumedElements ?? []) {
    registerResource(input.tag, input.item);
    addFlow(continuous, input.tag, -input.MassConsumptionRate * 1000);
  }
  for (const output of building.elementConverter?.outputElements ?? []) {
    registerResource(output.elementHash, output.item);
    addFlow(continuous, output.elementHash, output.massGenerationRate * 1000);
  }
  const recipeFlows = recipes.map((recipe) => {
    const flows = { ...continuous };
    for (const [items, sign] of [[recipe.ingredients, -1], [recipe.results, 1]]) for (const item of items ?? []) {
      if (item.doNotConsume && sign < 0) continue;
      registerResource(item.material, item.item, 'count');
      addFlow(flows, item.material, sign * item.amount / recipe.time * (resources[item.material].kind === 'mass' ? 1000 : 1));
    }
    return flows;
  });
  const first = recipes[0];
  const common = new Set(first.ingredients.map((item) => item.material));
  for (const recipe of recipes.slice(1)) for (const id of [...common]) if (!recipe.ingredients.some((item) => item.material === id)) common.delete(id);
  const options = recipes.map((recipe, index) => ({
    key: fabricator === 'EggCracker' ? recipe.ingredients[0].material : recipe.id,
    label: recipe.ingredients.filter((item) => fabricator === 'EggCracker' || !common.has(item.material)).map((item) => resources[item.material].name).join('、') || '默认',
    deltaFlows: difference(recipeFlows[index], recipeFlows[0]),
  }));
  const result = first.results[0];
  nodes.push({ id: `building:${key}`, category: 'building', subCategory: '食物',
    name: fabricator === 'EggCracker' ? cleanName(building.name) : `${resources[result.material].name}（${cleanName(building.name)}）`,
    dlc: building.dlc?.requiredDlcIds ?? [], icon: resolveIcon(fabricator === 'EggCracker' ? building.icon : result.item?.icon),
    flows: recipeFlows[0], variants: options.length > 1 ? [{ key: fabricator === 'EggCracker' ? 'egg' : 'recipe', label: fabricator === 'EggCracker' ? '蛋种' : '配方', options }] : undefined });
}
categoryIcons.building['食物'] = resolveIcon(codexEntries.get(codexEntries.get('MICROBEMUSHER')?.parentId?.toUpperCase())?.icon);

categoryIcons.plant = { 植物: resolveIcon(codexEntries.get('PLANTS')?.icon) };
const defaultGrowing = plants.find((plant) => plant.growing?.GROWTH_RATE && plant.growing?.WILD_GROWTH_RATE).growing;
const defaultWildScale = defaultGrowing.WILD_GROWTH_RATE / defaultGrowing.GROWTH_RATE;
const maturityBonus = (effect) => effect.modifiers.find((m) => m.AttributeId === 'MaturityDelta' && m.IsMultiplier)?.Value ?? 0;
for (const plant of plants) {
  if (plant.id === 'ColdBreather') continue;
  const flows = {};
  const inputs = {};
  const growthFlows = [];
  const scaleOnlyFlows = [];
  const variants = [];
  const irrigation = plant.irrigation?.consumedElements ?? [];
  for (const input of [...(plant.id === 'TubeWorm' ? irrigation.slice(0, 1) : irrigation), ...(plant.fertilization ?? [])]) {
    registerResource(input.tag, input.item);
    addFlow(inputs, input.tag, -input.massConsumptionRate * 1000);
  }
  Object.assign(flows, inputs);
  const crop = plant.branch?.crop ?? plant.crop;
  const hasCrop = crop?.cropDuration > 0 && crop.products?.length;
  if (plant.sapTree) {
    const sap = plant.sapTree;
    registerResource(sap.outputElement, sap.item);
    flows.__calories__ = -1000 / 600;
    flows[sap.outputElement] = 1000 * sap.kcalorieToKGConversionRatio * 1000 / 600;
  } else if (plant.spaceTree) {
    const tree = plant.spaceTree;
    registerResource(tree.productElement, tree.productItem);
    registerResource('WoodLog', tree.woodItem);
    const nectar = tree.sugarWaterCapacity / tree.optimalProductionDuration * 1000;
    const wood = tree.optimalAmountOfBranches * tree.branchWoodAmount / tree.branchGrowthDuration * 1000;
    flows[tree.productElement] = nectar;
    scaleOnlyFlows.push(tree.productElement);
    growthFlows.push('WoodLog');
    const full = tree.optimalAmountOfBranches;
    const partial = full - 2;
    variants.push({ key: 'outputMode', label: '产出模式', options: [
      { key: 'nectar_5', label: `产花蜜(${full}枝满光)`, deltaFlows: {}, growthScale: 1, tinkerScale: 0 },
      { key: 'nectar_3', label: `产花蜜(${partial}枝满光)`, deltaFlows: {}, growthScale: partial / full, tinkerScale: 0 },
      ...[full, partial].map((n) => ({ key: `wood_${n}`, label: `砍木料(${n}枝)`, deltaFlows: { [tree.productElement]: -nectar, WoodLog: wood }, growthScale: n / full, tinkerScale: n })),
    ] });
  } else if (hasCrop) {
    for (const product of crop.products) {
      registerResource(product.cropId, product.item, 'count');
      const resource = resources[product.cropId];
      const rate = product.quantity / crop.cropDuration * (plant.branch?.maxBranchCount ?? 1);
      const id = product.cropId;
      addFlow(flows, id, rate * (resource.kind === 'mass' ? 1000 : 1));
      if (!growthFlows.includes(id)) growthFlows.push(id);
    }
  } else if (!plant.oxyfern && !plant.oxyCoral) {
    const entry = codexEntries.get(plant.id.toUpperCase());
    const panel = widgets(entry?.contentContainers, 'CodexConversionPanel').find((p) => p.fabricator?.id === plant.id && p.to?.some(({ continuous, item }) => continuous && item?.amount > 0));
    if (panel) Object.assign(flows, panelFlows(panel));
  }
  if (plant.elementConsumer) {
    const consumer = plant.elementConsumer;
    registerResource(consumer.elementToConsume, consumer.item);
    addFlow(flows, consumer.elementToConsume, -consumer.consumptionRate * 1000);
  }
  if (plant.critterTrap) {
    registerResource(plant.critterTrap.outputElement, plant.critterTrap.item);
    addFlow(flows, plant.critterTrap.outputElement, plant.critterTrap.gasOutputRate * 1000);
  }
  const oxygen = plant.oxyfern ?? plant.oxyCoral;
  if (oxygen) {
    registerResource(oxygen.outputElement, oxygen.item);
    addFlow(flows, oxygen.outputElement, (oxygen.oxygenRate ?? oxygen.oxygenProductionRate) * 1000);
  }
  if (!Object.values(flows).some((rate) => rate > 0)) continue;
  if (!plant.sapTree && (plant.irrigation || plant.fertilization || plant.growing || plant.branch || oxygen || plant.elementConsumer)) {
    const wild = {};
    for (const [id, rate] of Object.entries(inputs)) addFlow(wild, id, -rate);
    if (plant.elementConsumer) {
      const c = plant.elementConsumer;
      addFlow(wild, c.elementToConsume, (c.consumptionRate - c.wildConsumptionRate) * 1000);
    }
    if (oxygen) addFlow(wild, oxygen.outputElement, -flows[oxygen.outputElement] * (1 - oxygen.wildMultiplier));
    // Plants represented by a codex conversion panel retain their previous wild scaling.
    if (!hasCrop && !oxygen && !plant.spaceTree) for (const [id, rate] of Object.entries(flows)) {
      if (!(id in inputs) && id !== plant.elementConsumer?.elementToConsume) addFlow(wild, id, -rate * (1 - (plant.growing?.WILD_GROWTH_RATE / plant.growing?.GROWTH_RATE || defaultWildScale)));
    }
    const wildScale = plant.spaceTree ? 1 / plant.spaceTree.wildSpeedModifier : (plant.growing?.WILD_GROWTH_RATE / plant.growing?.GROWTH_RATE || defaultWildScale);
    const options = [{ key: 'domestic', label: plant.id === 'TubeWorm' ? '人工(浑浊浓盐水)' : '人工种植', deltaFlows: {} }];
    if (plant.id === 'TubeWorm') {
      const [first, second] = irrigation;
      registerResource(second.tag, second.item);
      options.push({ key: 'domestic_brine', label: '人工(浓盐水)', deltaFlows: { [first.tag]: first.massConsumptionRate * 1000, [second.tag]: -second.massConsumptionRate * 1000 } });
    }
    options.push({ key: 'wild', label: '野生种植', deltaFlows: wild, growthScale: wildScale });
    variants.unshift({ key: 'cultivation', label: '种植方式', options });
  }
  if (plant.branch && !plant.spaceTree) {
    const full = plant.branch.maxBranchCount;
    const counts = plant.id === 'ForestTree' ? Array.from({ length: full }, (_, i) => full - i) : [full, full / 2, full / 4];
    const unit = plant.id === 'ForestTree' ? '枝' : '节';
    variants.push({ key: 'branches', label: '有效分枝数', options: counts.map((n) => ({ key: String(n), label: `${n}${unit}${n === full ? '(满)' : ''}`, deltaFlows: {}, growthScale: n / full, tinkerScale: n })) });
  }
  if (hasCrop && (plant.branch ? plant.branch.canTinker : plant.canTinker)) {
    const tinker = plantBuffs.farmTinker;
    const bonus = maturityBonus(tinker.effect);
    registerResource(tinker.materialTag, tinker.material);
    variants.push({ key: 'farmTinker', label: cleanName(tinker.effect.Name), options: [
      { key: 'off', label: '不施肥', deltaFlows: {} },
      { key: 'on', label: `施肥(+${bonus * 100}%)`, deltaFlows: {}, growthBonus: bonus, tinkerCost: { resourceId: tinker.materialTag, ratePerUnit: -tinker.massPerTinker * 1000 / tinker.effect.duration } },
    ] });
  }
  if (hasCrop && !plant.isAquatic) {
    const effects = [...plantBuffs.pollination];
    if (plant.requiresPollination) effects.sort((a, b) => Number(b.Id === 'ButterflyPollinated') - Number(a.Id === 'ButterflyPollinated'));
    const options = effects.map((effect) => ({ key: effect.Id, label: `${cleanName(effect.Name).replace(/^授粉[：:]/, '')}(+${maturityBonus(effect) * 100}%)`, deltaFlows: {}, growthBonus: maturityBonus(effect) }));
    if (!plant.requiresPollination) options.unshift({ key: 'none', label: '无', deltaFlows: {} });
    variants.push({ key: 'pollination', label: '照料/授粉', options });
  }
  nodes.push({ id: `plant:${plant.id}`, category: 'plant', subCategory: '植物', name: cleanName(plant.name), dlc: plant.dlc?.requiredDlcIds ?? [], icon: resolveIcon(plant.icon), flows, growthFlows: growthFlows.length ? growthFlows : undefined, scaleOnlyFlows: scaleOnlyFlows.length ? scaleOnlyFlows : undefined, variants: variants.length ? variants : undefined });
}

const speciesByCritter = new Map();
for (const entry of entries.filter((e) => e.parentId === 'CREATURES' && e.id.endsWith('SPECIES'))) {
  for (const subEntry of entry.subEntries ?? []) speciesByCritter.set(subEntry.id, { entry, subEntry });
}
categoryIcons.critter = {};
const critterById = new Map(critters.map((c) => [c.id, c]));
const modifier = (effects, id) => effects.find((m) => m.AttributeId === id)?.Value ?? 0;
const tameHappy = modifier(critterMechanics.tameEffect, 'Happiness') + modifier(critterMechanics.ranchedEffect.modifiers, 'Happiness');
const tameFertilityMult = 1 + tameHappy * critterMechanics.reproductionHappinessMultiplier;
const glumMetabolismScale = (100 + modifier(critterMechanics.glumTameEffect, 'Metabolism')) / 100;
const wildMetabolismScale = (100 + modifier(critterMechanics.wildEffect, 'Metabolism')) / 100;
const wildScaleGrowthScale = 1 + modifier(critterMechanics.wildEffect, 'ScaleGrowthDelta');
for (const critter of critters) {
  if (/(?:Baby|Egg)$/i.test(critter.id) || critter.incubation != null) continue;
  const match = speciesByCritter.get(critter.id);
  if (!match) continue;
  const { entry, subEntry } = match;
  const panels = widgets(subEntry.contentContainers, 'CodexConversionPanel');
  const diets = [];
  const seen = new Set();
  for (const panel of panels.filter((p) => p.fabricator?.id === critter.id && p.from?.length)) {
    const dietFlows = panelFlows(panel);
    const key = JSON.stringify(Object.entries(dietFlows).sort(([a], [b]) => a.localeCompare(b)));
    if (!Object.keys(dietFlows).length || seen.has(key)) continue;
    seen.add(key);
    diets.push({ label: cleanName(panel.title), flows: dietFlows });
  }
  const flows = { ...(diets[0]?.flows ?? {}) };
  const fixedFlows = {};
  const metabolismFlows = [...new Set(diets.flatMap((diet) => Object.keys(diet.flows)))];
  const shearFlows = [], happyFlows = [], variants = [];
  const addFixed = (id, rate) => { addFlow(flows, id, rate); addFlow(fixedFlows, id, rate); };
  if (critter.milkProduction) {
    const milk = critter.milkProduction;
    const delta = milk.effect?.modifiers?.filter((m) => m.AttributeId === 'MilkProductionDelta' && !m.IsMultiplier).reduce((sum, m) => sum + m.Value, milk.baseDelta ?? 0);
    if (delta > 0 && milk.effectCaloriesPerCycle > 0 && milk.calorieDelta < 0) {
      const uptime = Math.min(1, -milk.calorieDelta * 600 / milk.effectCaloriesPerCycle);
      registerResource(milk.element, milk.item);
      addFlow(flows, milk.element, milk.Capacity * delta / 100 * uptime * 1000);
      if (!metabolismFlows.includes(milk.element)) metabolismFlows.push(milk.element);
    }
  }
  const scale = critter.scaleGrowth ?? critter.wellFedShearable;
  const hasWellFedShear = !!critter.wellFedShearable;
  if (critter.canBeTamed) variants.push({ key: 'ranchMode', label: '养殖方式', options: [
    { key: 'tame', label: '精养', deltaFlows: {}, metabolismScale: 1, shearScale: 1, happyScale: 1, surplusScale: 1 },
    { key: 'glum', label: '驯化散养', deltaFlows: {}, metabolismScale: glumMetabolismScale, shearScale: hasWellFedShear ? glumMetabolismScale : 1, happyScale: 0, surplusScale: 0 },
    { key: 'wild', label: '野生', deltaFlows: {}, metabolismScale: wildMetabolismScale, shearScale: hasWellFedShear ? wildMetabolismScale * wildScaleGrowthScale : wildScaleGrowthScale, happyScale: 0, surplusScale: 0 },
  ] });
  const fertility = critter.fertility;
  if (fertility?.baseFertileCycles > 0 && fertility.eggPrefab && critter.lifespan > 0) {
    const incubation = critterById.get(fertility.eggPrefab)?.incubation;
    const baby = critterById.get(incubation?.spawnedCreature)?.babyMonitor;
    const adultCycles = critter.lifespan > (baby?.adultThreshold ?? 0) ? critter.lifespan - (baby?.adultThreshold ?? 0) : critter.lifespan;
    const replaceRate = 1 / (adultCycles * 600);
    const eggCount = Math.floor(adultCycles * tameFertilityMult / fertility.baseFertileCycles);
    const surplusRate = Math.max(0, eggCount - 1) * replaceRate;
    const shellMass = !incubation?.preventEggDrops && incubation?.eggShellRatio > 0 && incubation?.eggMass > 0 ? incubation.eggMass * incubation.eggShellRatio : 0;
    const drops = (critter.butcherable ?? []).filter((drop) => drop.amount > 0);
    const replacement = {};
    for (const drop of drops) { registerResource(drop.id, drop.item, 'count'); addFlow(replacement, drop.id, drop.amount * (resources[drop.id].kind === 'mass' ? 1000 : 1)); }
    if (shellMass) { registerResource('EggShell'); addFlow(replacement, 'EggShell', shellMass * 1000); }
    if (baby?.onGrowDropID && baby.onGrowDropUnits > 0) { registerResource(baby.onGrowDropID, baby.item, 'count'); addFlow(replacement, baby.onGrowDropID, baby.onGrowDropUnits * (resources[baby.onGrowDropID].kind === 'mass' ? 1000 : 1)); }
    for (const [id, amount] of Object.entries(replacement)) addFixed(id, amount * replaceRate);
    registerResource(fertility.eggPrefab, fertility.egg, 'count');
    const outputOptions = [{ key: 'egg', label: '产蛋', deltaFlows: {}, surplusDeltaFlows: { [fertility.eggPrefab]: surplusRate } }];
    if (drops.length || shellMass) outputOptions.push({ key: 'meat', label: drops.length ? '产肉' : '孵化取壳', deltaFlows: {}, surplusDeltaFlows: Object.fromEntries(Object.entries(replacement).map(([id, amount]) => [id, amount * surplusRate])) });
    const fs = critter.fertilityShearable;
    if (fs?.percentFertilityConsumedPerMilking > 0) {
      registerResource(fs.milkElement, fs.item);
      const count = Math.max(0, Math.floor((adultCycles * tameFertilityMult / fertility.baseFertileCycles - 1) / fs.percentFertilityConsumedPerMilking));
      outputOptions.push({ key: 'milk', label: '挤卵浆', deltaFlows: {}, surplusDeltaFlows: { [fs.milkElement]: count * fs.dropMass * 1000 * replaceRate } });
    }
    variants.push({ key: 'ranchOutput', label: '养殖产出', options: outputOptions });
  }
  if (diets.length > 1) variants.push({ key: 'diet', label: '食谱', options: diets.map((diet, index) => ({ key: `diet_${index}`, label: diet.label, deltaFlows: difference(diet.flows, diets[0].flows), ...(critter.wellFedShearable?.requiredDiet && !(diet.flows[critter.wellFedShearable.requiredDiet] < 0) ? { shearScale: 0 } : {}) })) });
  if (scale?.itemDroppedOnShear && scale.dropMass > 0) {
    const id = scale.itemDroppedOnShear;
    registerResource(id, scale.item, 'count');
    const rate = scale.dropMass * (hasWellFedShear ? 1 / (scale.growthDurationCycles * 600) : scale.defaultGrowthRate) * (resources[id].kind === 'mass' ? 1000 : 1);
    addFlow(flows, id, rate); shearFlows.push(id);
    variants.push({ key: 'shear', label: '剪毛', options: [{ key: 'yes', label: '剪毛', deltaFlows: {} }, { key: 'no', label: '不剪毛', deltaFlows: {}, shearScale: 0 }] });
  }
  if (critter.molt?.onGrowDropID) {
    const m = critter.molt; registerResource(m.onGrowDropID, m.item, 'count');
    addFlow(flows, m.onGrowDropID, m.massToDrop / 600 * (resources[m.onGrowDropID].kind === 'mass' ? 1000 : 1)); happyFlows.push(m.onGrowDropID);
  }
  if (critter.mucus) { const m = critter.mucus; registerResource(m.element, m.item); addFixed(m.element, (m.perCycle + m.dryLandBonusPerCycle) / 600 * 1000); }
  if (!Object.values(flows).some(Boolean) && !variants.length) continue;
  const subCategory = cleanName(entry.name);
  categoryIcons.critter[subCategory] = resolveIcon(entry.icon);
  nodes.push({ id: `critter:${critter.id}`, category: 'critter', subCategory, name: cleanName(critter.name), dlc: critter.dlc?.requiredDlcIds ?? [], icon: resolveIcon(critter.icon), flows, fixedFlows, metabolismFlows, shearFlows, happyFlows, variants: variants.length ? variants : undefined });
}

const duplicantIcon = resolveIcon(codexEntries.get('DUPLICANTS')?.icon)?.file;
if (!duplicantIcon || !existsSync(resolve(imagesDir, duplicantIcon))) {
  throw new Error(`缺少复制人图标：${duplicantIcon}`);
}
registerResource('Oxygen');
registerResource('ContaminatedOxygen');
registerResource('CarbonDioxide');
const pollutedRate = duplicant.contaminatedLungsIsMultiplier
  ? duplicant.oxygenUsedPerSecond * (1 + duplicant.contaminatedLungsAirDelta)
  : duplicant.oxygenUsedPerSecond + duplicant.contaminatedLungsAirDelta;
const oxygenFlows = { Oxygen: -roundRate(duplicant.oxygenUsedPerSecond * 1000), CarbonDioxide: roundRate(duplicant.oxygenUsedPerSecond * duplicant.oxygenToCo2Conversion * 1000) };
const pollutedFlows = { ContaminatedOxygen: -roundRate(pollutedRate * 1000), CarbonDioxide: roundRate(pollutedRate * duplicant.oxygenToCo2Conversion * 1000) };
const usesPerSecond = duplicant.bladderIncreasePerSecond / 100;
const flush = buildings.find(({ id }) => id === 'FlushToilet').flushToilet;
const wall = buildings.find(({ id }) => id === 'WallToilet').flushToilet;
const outhouse = buildings.find(({ id }) => id === 'Outhouse').toilet;
const flushFlows = (toilet) => ({ [toilet.water.id]: -toilet.massConsumedPerUse * 1000 * usesPerSecond, [toilet.outputElement]: toilet.massEmittedPerUse * 1000 * usesPerSecond });
const toiletFlows = [
  flushFlows(flush),
  { [outhouse.dirt.id]: -outhouse.dirtUsedPerFlush * 1000 * usesPerSecond, [outhouse.solidWastePerUse.elementID]: (outhouse.dirtUsedPerFlush + outhouse.solidWastePerUse.mass) * 1000 * usesPerSecond },
  flushFlows(wall),
  { [duplicant.floorPeeElement]: duplicant.peePerFloorPee * 1000 * usesPerSecond },
];
for (const flows of toiletFlows) for (const id of Object.keys(flows)) registerResource(id);
nodes.unshift({
  id: 'duplicant:standard',
  category: 'duplicant',
  subCategory: '标准复制人',
  name: '复制人',
  dlc: [],
  icon: { file: duplicantIcon },
  flows: {
    ...oxygenFlows,
    __calories__: -Math.abs(duplicant.caloriesBurnedPerSecond) / 1000,
    __heat__: roundRate(duplicant.heatKilowatts),
    ...toiletFlows[0],
  },
  variants: [{ key: 'breath', label: '呼吸方式', options: [
    { key: 'oxygen', label: '氧气', deltaFlows: {} },
    { key: 'polluted', label: '污染氧', deltaFlows: difference(pollutedFlows, oxygenFlows) },
  ] }, { key: 'toilet', label: '排泄方式', options: ['抽水马桶', '户外厕所', '墙排马桶', '排在地上'].map((label, index) => ({
    key: ['flush', 'outhouse', 'wall', 'floor'][index], label, deltaFlows: difference(toiletFlows[index], toiletFlows[0]),
  })) }],
});

const outDir = resolve(root, 'dist-v4/calculator');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'nodes.json'), JSON.stringify({
  schemaVersion: 4,
  buildVersion: new Date().toISOString(),
  resources,
  difficulty,
  categoryIcons,
  nodes,
}));

const multiModeCount = nodes.filter((node) => node.category === 'building' && node.variants).length;
console.log(`单模式建筑 ${nodes.filter((node) => node.category === 'building').length - multiModeCount}，多模式建筑 ${multiModeCount}，复制人 1，资源总数 ${Object.keys(resources).length}`);

const categoryCounts = nodes.filter((node) => node.category === 'building').reduce((counts, node) => {
  counts[node.subCategory] = (counts[node.subCategory] ?? 0) + 1;
  return counts;
}, {});
console.log('建筑分类：', categoryCounts);

console.log(`植物 ${nodes.filter((node) => node.category === 'plant').length}，小动物 ${nodes.filter((node) => node.category === 'critter').length}，物种 ${Object.keys(categoryIcons.critter).length}，资源 ${Object.keys(resources).length}`);
