import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
require('ts-node/register');
const { resolveNodeFlows, solveLPPlan } = require('../../src/lib/lp-solver/index.ts');
const dataset = JSON.parse(readFileSync(new URL('../../dist-v4/calculator/nodes.json', import.meta.url), 'utf8'));

const building = (id) => dataset.nodes.find((node) => node.id === `building:${id}`);
const node = (id, buildingId, mode = 'fixed', variantSelections = {}) => ({
  id, nodeId: building(buildingId).id, mode, variantSelections, count: 1,
});
const run = (nodes, resourceConstraints = {}) => solveLPPlan(dataset, { nodes, resourceConstraints });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `期望 ${expected}，实际 ${actual}`);
const electrolyzer = node('electrolyzer', 'Electrolyzer');

const duplicant = { id: 'duplicant', nodeId: 'duplicant:standard', mode: 'fixed', count: 1, variantSelections: {} };
const solvedElectrolyzer = { ...electrolyzer, mode: 'solve' };

test('藻类箱有光照时仅增加氧气产出', () => {
  const definition = building('AlgaeHabitat');
  const dark = resolveNodeFlows(definition, node('dark', 'AlgaeHabitat', 'fixed', { light: 'dark' }));
  const lit = resolveNodeFlows(definition, node('lit', 'AlgaeHabitat', 'fixed', { light: 'lit' }));
  near(dark.DirtyWater, 290.33);
  near(dark.CarbonDioxide, -0.333);
  near(lit.Oxygen, dark.Oxygen * 1.1);
  for (const id of new Set([...Object.keys(dark), ...Object.keys(lit)])) {
    if (id !== 'Oxygen') near(lit[id] ?? 0, dark[id] ?? 0);
  }
});

test('碎石机配方包括输入、全部产物及电力热量', () => {
  const definition = building('RockCrusher');
  const selected = node('crusher', 'RockCrusher', 'fixed', { recipe: 'RockCrusher_I_IronOre_O_Iron_Sand' });
  const flows = resolveNodeFlows(definition, selected);
  near(flows.IronOre, -2500);
  near(flows.Iron, 1250);
  near(flows.Sand, 1250);
  near(flows.__power__, -240);
  near(flows.__heat__, 16);
  assert.equal(definition.variants[0].options.length, 37);
});

test('堆肥堆覆盖游戏导出的可堆肥物并按质量换算', () => {
  const exported = JSON.parse(readFileSync(new URL('../../.cache/oni-v4-export/calculator-data.json', import.meta.url), 'utf8'));
  const definition = building('Compost');
  const options = definition.variants.find(({ key }) => key === 'Compostable').options;
  assert.equal(options.length, exported.compostables.length);
  for (const item of exported.compostables) {
    const id = item.id.startsWith('Compost') ? item.id.slice(7) : item.id;
    assert.ok(options.some((option) => option.key === id), id);
    const flows = resolveNodeFlows(definition, node(id, 'Compost', 'fixed', { Compostable: id }));
    const expected = dataset.resources[id].kind === 'count' ? -0.1 / item.mass : -100;
    near(flows[id], expected);
    near(flows.Dirt, 100);
  }
  assert.equal(dataset.resources.ButterflyPlantSeed.kind, 'count');
  assert.equal(dataset.resources.FilterPlantSeed.kind, 'count');
  assert.equal(dataset.resources.EggShell.kind, 'mass');
});

test('脱盐器各模式采用对应的输入和产出', () => {
  const definition = building('Desalinator');
  for (const [input, output, water, salt] of [
    ['SaltWater', 'Water', 4650, 350], ['Brine', 'Water', 3500, 1500], ['MurkyBrine', 'DirtyWater', 3500, 1500],
  ]) {
    const flows = resolveNodeFlows(definition, node('desalinator', 'Desalinator', 'fixed', { input }));
    near(flows[input], -5000);
    near(flows[output], water);
    near(flows.Salt, salt);
    near(flows.__power__, -480);
  }
});

test('配方建筑覆盖工业生产和多原料配方', () => {
  for (const id of ['Kiln', 'MetalRefinery', 'GlassForge', 'MilkPress', 'ChemicalRefinery', 'SupermaterialRefinery', 'FoodDehydrator']) {
    assert.ok(building(id)?.variants?.some(({ key }) => key === 'recipe'), id);
  }
  const flows = resolveNodeFlows(building('SludgePress'), node('press', 'SludgePress', 'fixed', { recipe: 'SludgePress_I_Mud_O_Dirt_Water' }));
  near(flows.Mud, -7500);
  near(flows.Dirt, 3000);
  near(flows.Water, 4500);
});

test('固定复制人汇总氧气、二氧化碳、食物和热量', () => {
  const result = run([duplicant]);
  assert.equal(result.status, 'optimal');
  assert.equal(result.netFlows.Oxygen, -100);
  near(result.netFlows.CarbonDioxide, 2);
  near(result.totals.calories, -1000 / 600);
  assert.equal(result.totals.heat, 0.084);
  assert.deepEqual(dataset.resources.__calories__, { id: '__calories__', name: '食物', kind: 'kcal' });
  assert.deepEqual(result.nodeValues.duplicant, { value: 1 });
});

test('复制人可切换氧气与污染氧呼吸', () => {
  const definition = dataset.nodes.find(({ id }) => id === duplicant.nodeId);
  const oxygen = resolveNodeFlows(definition, duplicant);
  const polluted = resolveNodeFlows(definition, { ...duplicant, variantSelections: { breath: 'polluted' } });
  near(oxygen.Oxygen, -100);
  near(oxygen.CarbonDioxide, 2);
  near(polluted.Oxygen ?? 0, 0);
  near(polluted.ContaminatedOxygen, -130);
  near(polluted.CarbonDioxide, 2.6);
});

test('氧气不得为负时可以求解出小数台电解器', () => {
  const result = run([duplicant, solvedElectrolyzer], { Oxygen: 'non_negative' });
  assert.equal(result.status, 'optimal');
  near(result.nodeValues.electrolyzer.value, 100 / 888);
  assert.equal(result.netFlows.Oxygen, 0);
});

test('电解补足复制人耗氧，氢气发电机消耗全部氢气', () => {
  const result = run([duplicant, solvedElectrolyzer, node('generator', 'HydrogenGenerator', 'solve')], {
    Oxygen: 'non_negative', Hydrogen: 'zero',
  });
  assert.equal(result.status, 'optimal');
  near(result.nodeValues.electrolyzer.value, 100 / 888);
  near(result.nodeValues.generator.value, (100 / 888) * (112 / 100));
  assert.equal(result.netFlows.Oxygen, 0);
  assert.equal(result.netFlows.Hydrogen, 0);
});

test('复制人缺少产氧节点时返回氧气无解诊断', () => {
  const result = run([duplicant], { Oxygen: 'non_negative' });
  assert.equal(result.status, 'infeasible');
  assert.match(result.diagnostics, /氧气.*缺少.*产出.*节点/);
});

test('氧气扩散器被拉动时诊断藻类产出缺口', () => {
  const result = run([{ ...duplicant, count: 3 }, node('diffuser', 'MineralDeoxidizer', 'solve')], {
    Oxygen: 'non_negative', Algae: 'non_negative',
  });
  assert.equal(result.status, 'infeasible');
  assert.match(result.diagnostics, /藻类.*产出/);
});

test('电解器被拉动时诊断氢气消耗缺口', () => {
  const result = run([{ ...duplicant, count: 3 }, solvedElectrolyzer], {
    Oxygen: 'non_negative', Hydrogen: 'zero',
  });
  assert.equal(result.status, 'infeasible');
  assert.match(result.diagnostics, /氢气.*消耗/);
});

test('固定数量必须是正整数', () => {
  for (const count of [0, -1, 1.5, NaN, Infinity]) {
    assert.equal(run([{ ...duplicant, count }]).status, 'error');
  }
});

test('固定电解器汇总物料与电力，并按实例 ID 返回数值', () => {
  const result = run([electrolyzer]);
  assert.equal(result.status, 'optimal');
  assert.equal(result.netFlows.Water, -1000);
  assert.equal(result.netFlows.Oxygen, 888);
  assert.equal(result.netFlows.Hydrogen, 112);
  assert.equal(result.totals.power, -120);
  assert.deepEqual(result.nodeValues.electrolyzer, { value: 1 });
});

test('氢气发电机配平电解器的氢气', () => {
  const result = run([electrolyzer, node('generator', 'HydrogenGenerator', 'solve')], { Hydrogen: 'zero' });
  assert.equal(result.status, 'optimal');
  near(result.nodeValues.generator.value, 1.12);
  assert.equal(result.netFlows.Hydrogen, 0);
  near(result.totals.power, 776);
});

test('石油和乙醇发电机实例独立求解，流量只含具体燃料', () => {
  const definition = building('PetroleumGenerator');
  const group = definition.variants.find(({ label }) => label === '燃料');
  const petroleum = node('petroleum', 'PetroleumGenerator', 'solve', { [group.key]: 'Petroleum' });
  const ethanol = node('ethanol', 'PetroleumGenerator', 'solve', { [group.key]: 'Ethanol' });
  const petroleumFlows = resolveNodeFlows(definition, petroleum);
  const ethanolFlows = resolveNodeFlows(definition, ethanol);
  assert.equal(resolveNodeFlows(definition, { ...petroleum, variantSelections: {} }).Petroleum, -2000);
  assert.equal(petroleumFlows.Petroleum, -2000);
  assert.equal(ethanolFlows.Ethanol, -2000);
  assert.ok(!('Petroleum' in ethanolFlows) && !('Ethanol' in petroleumFlows));
  for (const flows of [definition.flows, petroleumFlows, ethanolFlows]) {
    assert.ok(!('CombustibleLiquid' in flows));
  }

  // Two distinct supplies force different counts and expose collisions between instance IDs.
  const suppliedDataset = {
    ...dataset,
    nodes: [...dataset.nodes, { ...definition, id: 'test:supply', variants: [], flows: { Petroleum: 2000, Ethanol: 4000 } }],
  };
  const result = solveLPPlan(suppliedDataset, {
    nodes: [{ ...electrolyzer, id: 'supply', nodeId: 'test:supply' }, petroleum, ethanol],
    resourceConstraints: { Petroleum: 'zero', Ethanol: 'zero' },
  });
  assert.equal(result.status, 'optimal');
  near(result.nodeValues.petroleum.value, 1);
  near(result.nodeValues.ethanol.value, 2);
  assert.equal(result.netFlows.Petroleum, 0);
  assert.equal(result.netFlows.Ethanol, 0);
});

test('固定电解器受氢气归零约束时返回缺少消耗节点的诊断', () => {
  const result = run([electrolyzer], { Hydrogen: 'zero' });
  assert.equal(result.status, 'infeasible');
  assert.match(result.diagnostics, /氢气.*缺少.*消耗.*节点/);
  assert.equal(result.nodeValues.electrolyzer.value, 1);
});

test('建筑数据没有独立桥接节点，空气净化器按转换速率耗污染氧', () => {
  const buildings = dataset.nodes.filter(({ category }) => category === 'building');
  assert.equal(buildings.filter(({ variants }) => !variants).length, 29);
  assert.equal(buildings.filter(({ variants }) => variants).length, 41);
  assert.ok(!dataset.nodes.some(({ id }) => id === 'building:Shower'));
  assert.ok(!Object.hasOwn(dataset.categoryIcons.building, '水管'));
  assert.ok(dataset.nodes.some(({ id }) => id === duplicant.nodeId));
  assert.ok(!('Vacuum' in dataset.resources));
  assert.equal(dataset.resources.Oxygen.phase, 'gas');
  assert.equal(dataset.resources.Water.phase, 'liquid');
  assert.equal(dataset.resources.Sand.phase, 'solid');
  const definition = building('AirFilter');
  const group = definition.variants.find(({ label }) => label === '过滤介质');
  const sand = resolveNodeFlows(definition, node('sand', 'AirFilter'));
  const regolith = resolveNodeFlows(definition, node('regolith', 'AirFilter', 'fixed', { [group.key]: 'Regolith' }));
  assert.equal(sand.ContaminatedOxygen, -100);
  assert.equal(regolith.ContaminatedOxygen, -100);
  assert.equal(sand.Sand, regolith.Regolith);
  assert.ok(sand.Sand < 0 && !('Sand' in regolith) && !('Filter' in sand) && !('Filter' in regolith));
});

const phase = (id) => dataset.nodes.find((item) => item.id === `phase:${id}`);
const phaseNode = (id, key, mode = 'fixed') => ({ id: `${id}-${key}`, nodeId: `phase:${id}`, mode, count: 1, variantSelections: { transition: key } });
const transitionFlows = (id, key) => resolveNodeFlows(phase(id), phaseNode(id, key));

test('相变节点覆盖沸腾、冷凝副产物和连续相变链', () => {
  for (const [id, key, main, byproduct, mainRate, byproductRate] of [
    ['Brine', 'high', 'Steam', 'Salt', 700, 300],
    ['DirtyWater', 'high', 'Steam', 'Dirt', 990, 10],
    ['SourGas', 'low', 'LiquidMethane', 'Sulfur', 670, 330],
  ]) {
    const flows = transitionFlows(id, key);
    assert.equal(flows[id], -1000);
    assert.equal(flows[main], mainRate);
    assert.equal(flows[byproduct], byproductRate);
    assert.equal(Object.values(flows).reduce((sum, rate) => sum + rate, 0), 0);
  }
  const chain = run([
    phaseNode('CrudeOil', 'high'), phaseNode('Petroleum', 'high'),
    phaseNode('SourGas', 'low'), phaseNode('LiquidMethane', 'high'),
  ]);
  assert.equal(chain.status, 'optimal');
  near(chain.netFlows.CrudeOil, -1000);
  near(chain.netFlows.Petroleum, 0);
  near(chain.netFlows.SourGas, 0);
  near(chain.netFlows.LiquidMethane, -330);
  near(chain.netFlows.Methane, 1000);
});

test('相变节点覆盖升华和挥发', () => {
  assert.equal(transitionFlows('OxyRock', 'sublimate').Oxygen, 1000);
  assert.equal(transitionFlows('SlimeMold', 'sublimate').ContaminatedOxygen, 1000);
  assert.equal(transitionFlows('DirtyWater', 'sublimate').ContaminatedOxygen, 1000);
  assert.match(phase('SlimeMold').variants[0].options.find(({ key }) => key === 'sublimate').label, /^升华/);
  assert.match(phase('DirtyWater').variants[0].options.find(({ key }) => key === 'sublimate').label, /^挥发/);
});

test('正反相变同时参与求解时未使用方向保持为零', () => {
  const result = run([
    { id: 'e', nodeId: 'building:Electrolyzer', mode: 'fixed', count: 1, variantSelections: {} },
    phaseNode('Water', 'high', 'solve'),
    phaseNode('Steam', 'low', 'solve'),
  ], { Water: 'zero' });
  assert.equal(result.status, 'optimal');
  near(result.nodeValues['Water-high'].value, 0);
  near(result.nodeValues['Steam-low'].value, 1);
});

test('所有节点都有有效分类', () => {
  for (const definition of dataset.nodes) {
    assert.ok(['building', 'duplicant', 'plant', 'critter', 'phase'].includes(definition.category), definition.id);
    assert.ok(definition.subCategory?.trim(), definition.id);
  }
  assert.equal(dataset.nodes.find(({ id }) => id === 'building:Electrolyzer').subCategory, '氧气');
  assert.equal(dataset.nodes.find(({ id }) => id === 'building:HydrogenGenerator').subCategory, '电力');
});

const { formatMass, formatPower, formatHeat, formatCalories, formatCount, formatSolvedCount } = require('../../src/lib/lp-format.ts');

test('质量格式化换算单位并处理进位和浮点零', () => {
  for (const [value, expected] of [
    [0, '0 g'], [-1e-12, '0 g'], [0.01234, '+12.3 mg'], [0.99996, '+1 g'],
    [1, '+1 g'], [999.96, '+1 kg'], [1234, '+1.23 kg'],
    [999960, '+1 t'], [-1000000, '-1 t'], [300, '+300 g'],
  ]) assert.equal(formatMass(value), expected);
});

test('电力、热量和食物格式化单位及进位', () => {
  for (const [value, expected] of [[0, '0 W'], [-1e-12, '0 W'], [999.96, '+1 kW'], [-1234, '-1.23 kW']]) {
    assert.equal(formatPower(value), expected);
  }
  for (const [value, expected] of [
    [0, '0 kDTU'], [-1e-12, '0 kDTU'], [0.01234, '+12.3 DTU'],
    [0.99996, '+1 kDTU'], [1, '+1 kDTU'], [999.96, '+1 MDTU'], [-1234, '-1.23 MDTU'],
  ]) assert.equal(formatHeat(value), expected);
  assert.equal(formatCalories(0.337838), '+0.34 kcal');
  assert.equal(formatCalories(-1e-12), '0 kcal');
});

test('求解数量按显示位置设置精度', () => {
  assert.equal(formatSolvedCount(0.337838, 1), '0.3');
  assert.equal(formatSolvedCount(0.337838, 2), '0.34');
  assert.equal(formatSolvedCount(2, 1), '2');
  assert.equal(formatSolvedCount(0.04, 1), '0.04');
  assert.equal(formatSolvedCount(0.004, 1), '<0.01');
  assert.equal(formatSolvedCount(0.004, 2), '<0.01');
  assert.equal(formatSolvedCount(-1e-12, 2), '0');
});

const definition = (id) => dataset.nodes.find((item) => item.id === id);
const instance = (id, selections = {}, mode = 'fixed') => ({ id, nodeId: id, mode, count: 1, variantSelections: selections });

test('复制人与米虱木的食物平衡', () => {
  const result = run([{ ...duplicant, count: 3 }, instance('plant:BasicSingleHarvestPlant', {}, 'solve')], { __calories__: 'zero' });
  assert.equal(result.status, 'optimal');
  near(result.nodeValues['plant:BasicSingleHarvestPlant'].value, 15);
});

test('野生米虱木', () => {
  const plant = definition('plant:BasicSingleHarvestPlant');
  const wild = resolveNodeFlows(plant, instance(plant.id, { cultivation: 'wild' }));
  near(wild.Dirt ?? 0, 0);
  near(wild.BasicPlantFood * 600 * 600, 50);
  const result = run([{ ...duplicant, count: 3 }, instance(plant.id, { cultivation: 'wild' }, 'solve')], { __calories__: 'zero' });
  assert.equal(result.status, 'optimal');
  assert.ok(Math.abs(result.nodeValues[plant.id].value - 60) < 1e-5);
  assert.deepEqual(plant.variants.find((group) => group.key === 'cultivation').options.map((option) => option.key), ['domestic', 'wild']);
});

test('野生氧齿蕨按四分之一速率交换气体', () => {
  const plant = definition('plant:Oxyfern');
  const domestic = resolveNodeFlows(plant, instance(plant.id));
  const wild = resolveNodeFlows(plant, instance(plant.id, { cultivation: 'wild' }));
  near(wild.Water ?? 0, 0);
  near(wild.Dirt ?? 0, 0);
  assert.ok(domestic.CarbonDioxide < 0 && domestic.Oxygen > 0);
  near(wild.CarbonDioxide, domestic.CarbonDioxide * 0.25);
  near(wild.Oxygen, domestic.Oxygen * 0.25);
});

test('数量资源参与平衡并格式化', () => {
  const result = run([instance('plant:BasicFabricPlant')]);
  assert.equal(result.status, 'optimal');
  assert.equal(dataset.resources.BasicFabric.kind, 'count');
  assert.ok(result.netFlows.BasicFabric > 0);
  assert.equal(formatCount(0), '0 个');
  assert.equal(formatCount(1.25), '+1.25 个');
  assert.equal(formatCount(-1.25), '-1.25 个');
});

test('哈奇食谱、产肉和德雷科剪毛选项', () => {
  const hatch = definition('critter:Hatch');
  const diet = hatch.variants.find(({ key }) => key === 'diet');
  const sandstone = diet.options.find((option) => (resolveNodeFlows(hatch, instance(hatch.id, { diet: option.key })).SandStone ?? 0) < 0);
  assert.ok(sandstone);
  const flows = resolveNodeFlows(hatch, instance(hatch.id, { diet: sandstone.key, ranchOutput: 'meat' }));
  assert.ok(flows.SandStone < 0 && flows.Carbon > 0 && flows.Meat > 0);
  near(flows.HatchEgg ?? 0, 0);
  const drecko = definition('critter:Drecko');
  assert.ok(resolveNodeFlows(drecko, instance(drecko.id)).BasicFabric > 0);
  near(resolveNodeFlows(drecko, instance(drecko.id, { shear: 'no' })).BasicFabric ?? 0, 0);
});

test('叶块兽和尖块兽的食谱包含漫花果', () => {
  for (const id of ['critter:AlgaeStego', 'critter:Stego']) {
    const critter = definition(id);
    const diet = critter.variants.find(({ key }) => key === 'diet');
    assert.ok(diet.options.some((option) => option.label.includes('漫花果') && (resolveNodeFlows(critter, instance(id, { diet: option.key })).VineFruit ?? 0) < 0), id);
  }
});

test('复制人排泄方式使用导出数据', () => {
  const definition = dataset.nodes.find(({ id }) => id === duplicant.nodeId);
  for (const [key, expected] of Object.entries({
    flush: { Water: -5000, DirtyWater: 11700 },
    outhouse: { Dirt: -13000, ToxicSand: 19700 },
    wall: { Water: -2500, DirtyWater: 9200 },
    floor: { DirtyWater: 2000 },
  })) {
    const flows = resolveNodeFlows(definition, { ...duplicant, variantSelections: { toilet: key } });
    for (const id of ['Water', 'DirtyWater', 'Dirt', 'ToxicSand']) {
      assert.ok(dataset.resources[id]);
      assert.ok(Math.abs((flows[id] ?? 0) * 600 - (expected[id] ?? 0)) < 0.001, `${key}: ${id}`);
    }
  }
  assert.deepEqual(resolveNodeFlows(definition, duplicant), resolveNodeFlows(definition, { ...duplicant, variantSelections: { toilet: 'flush' } }));
});

test('难度调整复制人食物消耗和仿生人耗电', () => {
  const definition = dataset.nodes.find(({ id }) => id === duplicant.nodeId);
  for (const [id, multiplier] of Object.entries({ Disabled: 0, Easy: 0.5, Default: 1, Hard: 1.5, VeryHard: 2 })) {
    const option = dataset.difficulty.calorieBurn.find((entry) => entry.id === id);
    assert.equal(option.multiplier, multiplier);
    const options = { calorieBurnMultiplier: option.multiplier };
    near(resolveNodeFlows(definition, duplicant, options).__calories__, definition.flows.__calories__ * multiplier);
    near(solveLPPlan(dataset, { nodes: [duplicant], resourceConstraints: {} }, options).totals.calories, definition.flows.__calories__ * multiplier);
  }
  const bionic = { ...definition, flows: { __power__: -200 } };
  assert.equal(resolveNodeFlows(bionic, duplicant, { bionicDeltaWatts: 100 }).__power__, -300);
  assert.equal(resolveNodeFlows(bionic, duplicant, { bionicDeltaWatts: -300 }).__power__, 0);
});

const exported = JSON.parse(readFileSync(new URL('../../.cache/oni-v4-export/calculator-data.json', import.meta.url), 'utf8'));
const sourcePlant = (id) => exported.plants.find((plant) => plant.id === id);
const plantFlows = (id, selections = {}) => resolveNodeFlows(definition(`plant:${id}`), instance(`plant:${id}`, selections));

test('多分枝产量、消耗与肥料按选择计算', () => {
  for (const [id, partial, output, input] of [['VineMother', 12, 'VineFruit', 'Water'], ['ForestTree', 3, 'WoodLog', 'DirtyWater'], ['SeaTree', 4, 'SeaFairy', 'DirtyWater']]) {
    const source = sourcePlant(id);
    const full = plantFlows(id);
    const reduced = plantFlows(id, { branches: String(partial), farmTinker: 'on' });
    near(reduced[output], full[output] * partial / source.branch.maxBranchCount * 2);
    near(reduced[input], full[input]);
    near(reduced.Fertilizer, -exported.plantBuffs.farmTinker.massPerTinker * 1000 / exported.plantBuffs.farmTinker.effect.duration * partial);
    const wild = plantFlows(id, { cultivation: 'wild', branches: String(partial), farmTinker: 'on' });
    near(wild[input] ?? 0, 0);
    near(wild[output], reduced[output] * sourcePlant('ForestTree').growing.WILD_GROWTH_RATE / sourcePlant('ForestTree').growing.GROWTH_RATE);
  }
});

test('糖心树花蜜免疫加速，木料和肥料随分枝数变化', () => {
  const base = plantFlows('SpaceTree');
  const buff = { farmTinker: 'on', pollination: 'ButterflyPollinated' };
  const nectar = plantFlows('SpaceTree', { ...buff, outputMode: 'nectar_3' });
  near(nectar.SugarWater, base.SugarWater * 3 / 5);
  assert.equal(nectar.Fertilizer, undefined);
  const wood = plantFlows('SpaceTree', { ...buff, outputMode: 'wood_3' });
  assert.equal(wood.SugarWater, undefined);
  const source = sourcePlant('SpaceTree').spaceTree;
  near(wood.WoodLog, 3 * source.branchWoodAmount / source.branchGrowthDuration * 1000 * 2.25);
  near(plantFlows('SpaceTree', { ...buff, cultivation: 'wild' }).SugarWater, base.SugarWater / source.wildSpeedModifier);
});

test('特殊植物按导出数据处理替代灌溉、气体和产物', () => {
  const tube = plantFlows('TubeWorm');
  const brine = plantFlows('TubeWorm', { cultivation: 'domestic_brine' });
  assert.ok(tube.MurkyBrine < 0 && !tube.Brine && brine.Brine < 0 && !brine.MurkyBrine);
  assert.ok(tube.Sulfur < 0 && brine.Sulfur < 0);
  const wildTube = plantFlows('TubeWorm', { cultivation: 'wild' });
  assert.equal(wildTube.Sulfur, undefined); assert.equal(wildTube.MurkyBrine, undefined);
  for (const id of ['SaltPlant', 'BlueGrass', 'Dinofern']) {
    const c = sourcePlant(id).elementConsumer;
    near(plantFlows(id)[c.elementToConsume], -c.consumptionRate * 1000);
    near(plantFlows(id, { cultivation: 'wild' })[c.elementToConsume], -c.wildConsumptionRate * 1000);
  }
  const trap = sourcePlant('CritterTrapPlant').critterTrap;
  near(plantFlows('CritterTrapPlant', { cultivation: 'wild', farmTinker: 'on' })[trap.outputElement], trap.gasOutputRate * 1000);
  for (const id of ['Oxyfern', 'OxyCoral']) {
    const p = sourcePlant(id); const oxygen = p.oxyfern ?? p.oxyCoral;
    const domestic = plantFlows(id); const wild = plantFlows(id, { cultivation: 'wild' });
    near(wild[oxygen.outputElement], domestic[oxygen.outputElement] * oxygen.wildMultiplier);
    for (const input of [...(p.irrigation?.consumedElements ?? []), ...(p.fertilization ?? [])]) assert.equal(wild[input.tag], undefined);
    assert.ok(!definition(`plant:${id}`).variants.some((group) => ['farmTinker', 'pollination'].includes(group.key)));
  }
  const sap = sourcePlant('SapTree').sapTree;
  near(plantFlows('SapTree').__calories__, -1000 / 600);
  near(plantFlows('SapTree')[sap.outputElement], 1000 * sap.kcalorieToKGConversionRatio * 1000 / 600);
  assert.equal(definition('plant:SapTree').variants, undefined);
  assert.equal(definition('plant:ColdBreather'), undefined);
});

test('授粉、农民呵护和野生倍率叠加，水生不授粉且玉米强制授粉', () => {
  const id = 'MushroomPlant';
  const base = plantFlows(id).Mushroom;
  const wild = plantFlows(id, { cultivation: 'wild', farmTinker: 'on', pollination: 'ButterflyPollinated' });
  const p = sourcePlant(id);
  const tinker = exported.plantBuffs.farmTinker.effect.modifiers.find((m) => m.AttributeId === 'MaturityDelta').Value;
  const pollination = exported.plantBuffs.pollination.find((e) => e.Id === 'ButterflyPollinated').modifiers.find((m) => m.AttributeId === 'MaturityDelta').Value;
  near(wild.Mushroom, base * p.growing.WILD_GROWTH_RATE / p.growing.GROWTH_RATE * (1 + tinker + pollination));
  for (const aquatic of ['SeaTree', 'TubeWorm']) assert.ok(!definition(`plant:${aquatic}`).variants.some((group) => group.key === 'pollination'));
  const corn = definition('plant:GardenFoodPlant');
  const choices = corn.variants.find((group) => group.key === 'pollination').options;
  assert.equal(choices[0].key, 'ButterflyPollinated');
  assert.ok(!choices.some((option) => option.key === 'none'));
  near(plantFlows('GardenFoodPlant').GardenFoodPlantFood, corn.flows.GardenFoodPlantFood * (1 + pollination));
});

test('拟芽产出拟种且不能被拟蛾授粉', () => {
  const plant = sourcePlant('ButterflyPlant');
  const moth = exported.critters.find((critter) => critter.id === 'Butterfly');
  const seed = moth.butcherable.find((drop) => drop.id === plant.seedProducer.seedId);
  const flows = plantFlows('ButterflyPlant');
  near(flows[seed.id], plant.crop.products[0].quantity * seed.amount / plant.crop.cropDuration);
  assert.equal(flows.Butterfly, undefined);
  const options = definition('plant:ButterflyPlant').variants.find((group) => group.key === 'pollination').options;
  assert.ok(!options.some((option) => option.key === 'ButterflyPollinated'));
  assert.ok(options.some((option) => option.key !== 'none'));
});

test('食材桥接支持固定节点并防止透支', () => {
  const plant = instance('plant:BasicSingleHarvestPlant');
  const fixed = run([duplicant, { ...plant, count: 5 }], { __calories__: 'non_negative' });
  assert.equal(fixed.status, 'optimal');
  near(fixed.totals.calories, 0);
  assert.ok(!Object.keys(fixed.nodeValues).some((id) => id.startsWith('eat:')));
  const deficit = run([{ ...duplicant, count: 3 }, plant], { __calories__: 'non_negative' });
  assert.equal(deficit.status, 'infeasible');
  const raw = run([plant]);
  assert.ok(raw.netFlows.BasicPlantFood > 0);
});

test('禁食米虱后烹饪链供给复制人', () => {
  const plant = instance('plant:BasicSingleHarvestPlant', {}, 'solve');
  const cooker = instance('building:CookingStation', { recipe: 'CookingStation_I_BasicPlantFood_O_PickledMeal' }, 'solve');
  const project = { nodes: [{ ...duplicant, count: 3 }, plant, cooker], resourceConstraints: { BasicPlantFood: 'non_negative', __calories__: 'zero' }, disabledEdibles: ['BasicPlantFood'] };
  const result = solveLPPlan(dataset, project);
  assert.equal(result.status, 'optimal');
  near(result.nodeValues[plant.id].value, 15);
  assert.ok(result.nodeValues[cooker.id].value > 0);
  assert.equal(solveLPPlan(dataset, { ...project, nodes: project.nodes.slice(0, 2) }).status, 'infeasible');
});

test('漫花果在复制人和叶块兽之间分流', () => {
  const critter = definition('critter:AlgaeStego');
  const diet = critter.variants.find(({ key }) => key === 'diet').options.find((option) => (resolveNodeFlows(critter, instance(critter.id, { diet: option.key })).VineFruit ?? 0) < 0);
  const solo = run([instance(critter.id, { diet: diet.key })]);
  assert.equal(solo.status, 'optimal');
  assert.ok(solo.netFlows.VineFruit < 0);
  const result = run([{ ...duplicant, count: 3 }, instance('plant:VineMother', {}, 'solve'), instance(critter.id, { diet: diet.key })], { VineFruit: 'non_negative', __calories__: 'zero' });
  assert.equal(result.status, 'optimal');
  near(result.netFlows.VineFruit, 0);
  near(result.totals.calories, 0);
});

test('烹饪建筑按配方选择并保留持续流', () => {
  const egg = building('EggCracker');
  assert.equal(egg.variants.find(({ key }) => key === 'recipe').options.length, 53);
  const gas = building('GourmetCookingStation');
  assert.ok(gas.flows.Methane < 0 && gas.flows.CarbonDioxide > 0);
  const smoker = building('Smoker');
  assert.ok(smoker && smoker.flows.CarbonDioxide > 0);
  assert.ok(smoker.variants.find(({ key }) => key === 'recipe').options.some(({ label }) => label.includes('木')));
  const grill = building('CookingStation');
  const seedRecipe = 'CookingStation_I_ButterflyPlantSeed_O_ButterflyFood';
  const seedFlows = resolveNodeFlows(grill, instance(grill.id, { recipe: seedRecipe }));
  assert.ok(seedFlows.ButterflyPlantSeed < 0 && seedFlows.ButterflyFood > 0);
  assert.ok(grill.variants.find(({ key }) => key === 'recipe').options.some(({ key, label }) => key === seedRecipe && label.includes('拟种') && label.includes('烘烤拟种')));
});

test('哈奇蛋可经敲蛋桌和电动烤炉制成煎蛋卷', () => {
  const hatch = instance('critter:Hatch', {}, 'solve');
  const cracker = instance('building:EggCracker', { recipe: 'EggCracker_I_HatchEgg_O_EggShell_RawEgg' }, 'solve');
  const cooker = instance('building:CookingStation', { recipe: 'CookingStation_I_RawEgg_O_CookedEgg' }, 'solve');
  const project = { nodes: [duplicant, hatch, cracker, cooker], resourceConstraints: { HatchEgg: 'non_negative', RawEgg: 'non_negative', __calories__: 'zero' }, disabledEdibles: ['RawEgg'] };
  const result = solveLPPlan(dataset, project);
  assert.equal(result.status, 'optimal');
  assert.ok(result.nodeValues[cracker.id].value > 0 && result.nodeValues[cooker.id].value > 0);
  near(result.netFlows.RawEgg, 0);
});

test('养殖方式保留续种产物，只缩放代谢与净余', () => {
  const hatch = definition('critter:Hatch');
  const diet = hatch.variants.find((v) => v.key === 'diet').options.find((o) => (resolveNodeFlows(hatch, instance(hatch.id, { diet: o.key })).SandStone ?? 0) < 0);
  const get = (mode, output) => resolveNodeFlows(hatch, instance(hatch.id, { diet: diet.key, ranchMode: mode, ranchOutput: output }));
  const tame = get('tame', 'egg');
  near(tame.HatchEgg * 95 * 600, 14);
  for (const [mode, ratio] of [['glum', 0.2], ['wild', 0.25]]) {
    const egg = get(mode, 'egg'), meat = get(mode, 'meat');
    near(egg.SandStone / tame.SandStone, ratio);
    near(egg.HatchEgg ?? 0, 0);
    near(egg.Meat, tame.Meat);
    near(egg.EggShell, tame.EggShell);
    near(meat.Meat, egg.Meat);
    near(meat.EggShell, egg.EggShell);
  }
  const meat = get('tame', 'meat');
  near(meat.Meat * 95 * 600, 30);
  near(meat.EggShell * 95 * 600, 15000);
});

test('剪毛方式和指定食谱交叉缩放', () => {
  for (const [id, output, glum, wild] of [['Drecko', 'BasicFabric', 1, 0.25], ['DreckoPlastic', 'Polypropylene', 1, 0.25], ['WoodDeer', 'WoodLog', 0.2, 0.0625], ['IceBelly', 'IceBellyFur', 0.2, 0.0625], ['SeaTurtle', 'Cuprite', 0.2, 0.0625]]) {
    const critter = definition(`critter:${id}`);
    const shearId = critter.shearFlows[0];
    const get = (mode) => resolveNodeFlows(critter, instance(critter.id, { ranchMode: mode }))[shearId] ?? 0;
    assert.ok(get('tame') > 0, `${id} ${output}`);
    near(get('glum') / get('tame'), glum);
    near(get('wild') / get('tame'), wild);
    near(resolveNodeFlows(critter, instance(critter.id, { shear: 'no' }))[shearId] ?? 0, 0);
  }
  for (const [id, food] of [['GoldBelly', 'FriesCarrot'], ['GlassDeer', 'Katairite']]) {
    const critter = definition(`critter:${id}`), options = critter.variants.find((v) => v.key === 'diet').options;
    const eligible = options.find((o) => (resolveNodeFlows(critter, instance(critter.id, { diet: o.key }))[food] ?? 0) < 0);
    const other = options.find((o) => o.key !== eligible.key);
    assert.ok(resolveNodeFlows(critter, instance(critter.id, { diet: eligible.key }))[critter.shearFlows[0]] > 0);
    near(resolveNodeFlows(critter, instance(critter.id, { diet: other.key }))[critter.shearFlows[0]] ?? 0, 0);
  }
});

test('蜕壳、粘蛋白及海马卵浆遵循养殖方式', () => {
  for (const id of ['CrabWood', 'Snail', 'SnailIron']) {
    const critter = definition(`critter:${id}`), shell = critter.happyFlows[0];
    const get = (mode) => resolveNodeFlows(critter, instance(critter.id, { ranchMode: mode }));
    near(get('tame')[shell] - (get('wild')[shell] ?? 0), (id === 'CrabWood' ? 100 : 10) * 1000 / 600);
    near(get('glum')[shell] ?? 0, get('wild')[shell] ?? 0);
    if (id !== 'CrabWood') for (const mode of ['tame', 'glum', 'wild']) near(get(mode).Mucus, 50);
  }
  const horse = definition('critter:SeaHorse');
  for (const mode of ['tame', 'glum', 'wild']) {
    const milk = resolveNodeFlows(horse, instance(horse.id, { ranchMode: mode, ranchOutput: 'milk' })).FishMilk ?? 0;
    if (mode === 'tame') assert.ok(milk > 0); else near(milk, 0);
  }
});

test('海牛和鱿鱼按导出效果及容量产奶', () => {
  const exported = JSON.parse(readFileSync(new URL('../../.cache/oni-v4-export/calculator-data.json', import.meta.url), 'utf8'));
  for (const id of ['Moo', 'DieselMoo', 'Squid']) {
    const critter = definition(`critter:${id}`), milk = exported.critters.find((c) => c.id === id).milkProduction;
    const delta = milk.effect.modifiers.find((m) => m.AttributeId === 'MilkProductionDelta').Value + milk.baseDelta;
    const expected = milk.Capacity * delta / 100 * Math.min(1, -milk.calorieDelta * 600 / milk.effectCaloriesPerCycle) * 1000;
    for (const [mode, scale] of [['tame', 1], ['glum', 0.2], ['wild', 0.25]]) {
      const flows = resolveNodeFlows(critter, instance(critter.id, { ranchMode: mode }));
      near(flows[milk.element], expected * scale);
    }
  }
});

test('抛壳蟹与木壳蟹续种和余蛋均计入幼体蜕壳', () => {
  for (const [id, shell, death, baby] of [['Crab', 'CrabShell', 60, 30], ['CrabWood', 'CrabWoodShell', 500, 50]]) {
    const critter = definition(`critter:${id}`);
    const flows = (mode, output) => resolveNodeFlows(critter, instance(critter.id, { ranchMode: mode, ranchOutput: output }));
    near(flows('wild', 'egg')[shell] * 95 * 600, (death + baby) * 1000);
    const tameEgg = flows('tame', 'egg'), tameMeat = flows('tame', 'meat');
    near((tameMeat[shell] - tameEgg[shell]) * 95 * 600, 14 * (death + baby) * 1000);
  }
});
