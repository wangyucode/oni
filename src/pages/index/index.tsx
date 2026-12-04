import { useMemo, useState } from 'react';
import Taro, { useShareAppMessage } from '@tarojs/taro';
import { AdCustom, Picker, Radio, Text, View } from '@tarojs/components';
import { Button, Cell, Loading } from '@nutui/nutui-react-taro';
import { ArrowRight, Plus } from '@nutui/icons-react-taro';
import NodePickerPopup, { CalculatorIcon, formatMass, formatPower, formatHeat, formatCalories, formatCount, formatSolvedCount } from '@/components/lp/NodePickerPopup';
import NodeEditPopup from '@/components/lp/NodeEditPopup';
import GlobalSvgFilters from '@/components/ui/GlobalSvgFilters';
import { useCalculatorData } from '@/contexts/CalculatorDataContext';
import { useLPPlan } from '@/contexts/LPPlanContext';
import type { MergeResult } from '@/contexts/LPPlanContext';
import { HUNGER_OPTIONS, transValue, useUnit } from '@/contexts/UnitContext';
import { resolveNodeFlows } from '@/lib/lp-solver';
import { RESOURCE_CALORIES, RESOURCE_HEAT, RESOURCE_POWER } from '@/types/calculator';
import type { CalcNodeDef, LPNodeInstance, ResourceConstraintMode } from '@/types/calculator';
import { sharedMessage } from '@/types/data';

import './index.scss';

const constraintLabels: Record<ResourceConstraintMode, string> = {
  free: '不限',
  non_negative: '≥0',
  zero: '=0',
};
const timeUnits = ['秒', '周期'] as const;
const difficultyLabels: Record<string, string> = {
  Disabled: HUNGER_OPTIONS[0].label,
  Easy: HUNGER_OPTIONS[1].label,
  Default: HUNGER_OPTIONS[2].label,
  Hard: HUNGER_OPTIONS[3].label,
  VeryHard: HUNGER_OPTIONS[4].label,
};
const formatDifficulty = (option: { id: string; label: string; multiplier: number }) =>
  `${difficultyLabels[option.id] ?? option.label} (${option.multiplier * 100}%)`;

export default function Index() {
  useShareAppMessage(() => sharedMessage);
  const { dataset, loading, error, refresh } = useCalculatorData();
  const plan = useLPPlan();
  const { activeProject, projects, solution } = plan;
  const { timeUnit, setTimeUnit } = useUnit();
  const [showNodePicker, setShowNodePicker] = useState(false);
  const [editingId, setEditingId] = useState<string>();
  const [adding, setAdding] = useState<{ definition: CalcNodeDef; node: LPNodeInstance }>();

  const definitions = useMemo(() => new Map(dataset?.nodes.map((node) => [node.id, node])), [dataset]);
  const filterIds = useMemo(() => {
    const icons = [...(dataset?.nodes ?? []), ...Object.values(dataset?.resources ?? {})];
    return [...new Set(icons.flatMap(({ icon }) => icon?.tintHex ? [`colorMultiply-${icon.tintHex}`] : []))];
  }, [dataset]);

  if (loading) return <View className='page lp-page'><Loading>正在加载计算数据</Loading></View>;
  if (error || !dataset) {
    return (
      <View className='page lp-page'>
        <Text>计算数据加载失败</Text>
        <Button type='primary' onClick={refresh}>重试</Button>
      </View>
    );
  }

  const activeNodes = activeProject.nodes.map((node) => ({ node, definition: definitions.get(node.nodeId) }));
  const editing = activeNodes.find(({ node }) => node.id === editingId);
  const resourceIds = new Set(Object.keys(activeProject.resourceConstraints));
  for (const { node, definition } of activeNodes) {
    if (!definition) continue;
    Object.keys(resolveNodeFlows(definition, node, plan.solverOptions)).forEach((id) => resourceIds.add(id));
  }
  const materials = [...resourceIds]
    .map((id) => dataset.resources[id])
    .filter((resource) => resource?.kind === 'mass' || resource?.kind === 'count')
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  const suffix = timeUnit === '秒' ? 's' : timeUnit;

  function showMerge(result: MergeResult, definition: CalcNodeDef) {
    if (!result.merged) return;
    const unit = { duplicant: '人', plant: '株', critter: '只', phase: 'kg/s' }[definition.category] ?? '台';
    Taro.showToast({ title: result.mode === 'solve' ? '已合并为待求解节点' : `已合并同类节点，当前 ${result.count} ${unit}`, icon: 'none' });
  }

  function confirm(title: string, content: string, action: () => void) {
    Taro.showModal({
      title,
      content,
      success: ({ confirm: confirmed }) => { if (confirmed) action(); },
    });
  }

  function balanceCell(id: string, name: string, rate: number, amount: string) {
    const mode = activeProject.resourceConstraints[id] ?? 'free';
    return (
      <View key={id} className={`lp-balance-cell${mode === 'free' ? '' : ' lp-constrained'}`}
        onClick={() => plan.cycleResourceConstraint(id)}
      >
        <View className='lp-resource-name'>
          <CalculatorIcon icon={dataset?.resources[id]?.icon} />
          <Text>{name}</Text>
        </View>
        <Text className={`lp-rate ${rate < 0 ? 'lp-negative' : rate > 0 ? 'lp-positive' : 'lp-muted'}`}>{amount}</Text>
        <View className='lp-balance-actions'>
          <Text className='lp-constraint'>{constraintLabels[mode]}</Text>
          {(dataset?.resources[id]?.caloriesPerUnit ?? 0) > 0 && <Text
            className={`lp-edible${activeProject.disabledEdibles?.includes(id) ? ' lp-edible-disabled' : ''}`}
            onClick={(event) => { event.stopPropagation(); plan.toggleEdibleFood(id); }}
          >{activeProject.disabledEdibles?.includes(id) ? '禁食' : '可食'}</Text>}
        </View>
      </View>
    );
  }

  return (
    <View className='page lp-page'>
      <GlobalSvgFilters extraFilterIds={filterIds} />
      <View className='lp-panel'>
        <View className='lp-section-header'>
          <Text className='lp-heading'>方案管理</Text>
          <Button size='small' type='primary' onClick={plan.addProject}>新建</Button>
        </View>
        {projects.map((project) => (
          <View className='lp-plan-row' key={project.id} onClick={() => plan.switchProject(project.id)}>
            <Text className='lp-plan-name'>{project.name}</Text>
            <Radio checked={project.id === activeProject.id} color='#7f3d5e' />
            <View onClick={(event) => event.stopPropagation()}>
              <Button size='small' type='danger' fill='outline'
                onClick={() => confirm('删除方案', `删除「${project.name}」？`, () => plan.removeProject(project.id))}
              >删除</Button>
            </View>
          </View>
        ))}
      </View>

      <View className='lp-panel lp-nodes'>
        <View className='lp-section-header'>
          <Text className='lp-heading'>转换节点</Text>
          <Button size='small' type='danger' fill='outline' disabled={!activeNodes.length && !resourceIds.size}
            onClick={() => confirm('清空方案', '清空此方案的转换节点和资源约束？', plan.clearProject)}
          >清空</Button>
        </View>
        <View className='lp-grid'>
          {activeNodes.map(({ node, definition }) => {
            const solved = solution.nodeValues[node.id];
            const variants = definition?.variants?.map(({ key, options }) =>
              (options.find((option) => option.key === node.variantSelections[key]) ?? options[0])?.label);
            return (
              <View className='lp-node-cell' key={node.id} onClick={() => setEditingId(node.id)}>
                <Text className={`lp-count${node.mode === 'solve' ? ' lp-count-solved' : ''}`}>
                  {node.mode === 'fixed' ? node.count : `解 ${solved ? formatSolvedCount(solved.value, 1) : '—'}`}
                </Text>
                <CalculatorIcon icon={definition?.icon} />
                <Text className='lp-name'>{definition?.name ?? node.nodeId}</Text>
                {variants?.length ? <Text className='lp-variant'>{variants.join(' / ')}</Text> : null}
              </View>
            );
          })}
          <View className='lp-node-cell lp-add' onClick={() => setShowNodePicker(true)}>
            <Plus size={20} />
            <Text>添加转换节点</Text>
          </View>
        </View>
      </View>

      {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-1f8971b0756777eb' adIntervals={30} />}

      <View className='lp-panel lp-balance'>
        <View className='lp-section-header'>
          <View className='lp-balance-heading'>
            <Text className='lp-heading'>资源平衡与约束</Text>
            <Text className='lp-hint'>点击卡片切换约束类型</Text>
          </View>
          {solution.status === 'optimal' && <Text className='lp-optimal'>已平衡</Text>}
        </View>
        {solution.status !== 'optimal' && <View className='lp-diagnostic'>{solution.diagnostics || '求解失败'}</View>}
        {materials.length > 0 && (
          <View className='lp-grid lp-materials'>
            {materials.map(({ id, name, kind }) => {
              const rate = solution.netFlows[id] ?? 0;
              return balanceCell(id, name, rate, `${(kind === 'mass' ? formatMass : formatCount)(transValue(rate, timeUnit))}/${suffix}`);
            })}
          </View>
        )}
        <View className='lp-grid lp-totals'>
          {balanceCell(RESOURCE_POWER, '电力', solution.totals.power, formatPower(solution.totals.power))}
          {balanceCell(RESOURCE_HEAT, '热量', solution.totals.heat, `${formatHeat(transValue(solution.totals.heat, timeUnit))}/${suffix}`)}
          {balanceCell(RESOURCE_CALORIES, '食物', solution.totals.calories, `${formatCalories(transValue(solution.totals.calories, timeUnit))}/${suffix}`)}
        </View>
      </View>

      <View className='lp-panel lp-settings'>
        <Text className='lp-heading'>全局设置</Text>
        <Cell.Group>
        <Picker mode='selector' range={[...timeUnits]} value={timeUnits.indexOf(timeUnit)}
          onChange={({ detail }) => {
            const unit = timeUnits[Number(detail.value)];
            if (unit) setTimeUnit(unit);
          }}
        >
          <Cell align='center' title='时间单位' clickable extra={
            <View className='lp-row lp-setting-value'><Text>{timeUnit}</Text><ArrowRight size={12} /></View>
          }
          />
        </Picker>
        <Picker mode='selector' range={dataset.difficulty.calorieBurn.map(formatDifficulty)}
          value={Math.max(0, dataset.difficulty.calorieBurn.findIndex(({ id }) => id === plan.difficultyId))}
          onChange={({ detail }) => {
            const option = dataset.difficulty.calorieBurn[Number(detail.value)];
            if (option) plan.setDifficultyId(option.id);
          }}
        >
          <Cell align='center' title='游戏难度' clickable extra={
            <View className='lp-row lp-setting-value'><Text>{(() => { const option = dataset.difficulty.calorieBurn.find(({ id }) => id === plan.difficultyId) ?? dataset.difficulty.calorieBurn.find(({ id }) => id === 'Default'); return option ? formatDifficulty(option) : ''; })()}</Text><ArrowRight size={12} /></View>
          }
          />
        </Picker>
        </Cell.Group>
      </View>

      {showNodePicker && (
        <NodePickerPopup nodes={dataset.nodes} categoryIcons={dataset.categoryIcons}
          onClose={() => setShowNodePicker(false)}
          onAdd={(definition) => {
            setShowNodePicker(false);
            setAdding({ definition, node: { id: '', nodeId: definition.id, mode: definition.category === 'duplicant' ? 'fixed' : 'solve', count: 1, variantSelections: Object.fromEntries((definition.variants ?? []).filter((group) => group.options.length).map((group) => [group.key, group.options[0].key])) } });
          }}
        />
      )}
      {adding && (
        <NodeEditPopup kind='add' definition={adding.definition} node={adding.node}
          onChange={(patch) => setAdding({ ...adding, node: { ...adding.node, ...patch, variantSelections: { ...adding.node.variantSelections, ...patch.variantSelections } } })}
          onAdd={() => {
            showMerge(plan.addNode({ definition: adding.definition, mode: adding.node.mode, count: adding.node.count, variantSelections: adding.node.variantSelections }), adding.definition);
            setAdding(undefined);
          }}
          onClose={() => setAdding(undefined)}
        />
      )}
      {editing?.definition && (
        <NodeEditPopup definition={editing.definition} node={editing.node}
          onChange={(patch) => {
            const result = plan.updateNode(editing.node.id, patch);
            if (result?.merged && editing.definition) { showMerge(result, editing.definition); setEditingId(result.targetId); }
          }}
          onRemove={() => {
            plan.removeNode(editing.node.id);
            setEditingId(undefined);
          }}
          onClose={() => setEditingId(undefined)}
        />
      )}
    </View>
  );
}
