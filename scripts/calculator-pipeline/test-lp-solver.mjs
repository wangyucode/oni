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
  assert.equal(buildings.filter(({ variants }) => !variants).length, 35);
  assert.equal(buildings.filter(({ variants }) => variants).length, 8);
  assert.deepEqual(dataset.nodes.filter((node) => !buildings.includes(node)).map(({ id }) => id), [duplicant.nodeId]);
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

test('所有节点都有有效分类', () => {
  for (const definition of dataset.nodes) {
    assert.ok(['building', 'duplicant'].includes(definition.category), definition.id);
    assert.ok(definition.subCategory?.trim(), definition.id);
  }
  assert.equal(dataset.nodes.find(({ id }) => id === 'building:Electrolyzer').subCategory, '氧气');
  assert.equal(dataset.nodes.find(({ id }) => id === 'building:HydrogenGenerator').subCategory, '电力');
});

const { formatMass, formatPower, formatHeat, formatCalories, formatSolvedCount } = require('../../src/lib/lp-format.ts');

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
