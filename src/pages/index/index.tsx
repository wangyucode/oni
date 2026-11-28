import { useMemo, useState } from 'react';
import Taro, { useShareAppMessage } from '@tarojs/taro';
import { AdCustom, Picker, Radio, Text, View } from '@tarojs/components';
import { Button, Cell, Loading } from '@nutui/nutui-react-taro';
import { ArrowRight, Plus } from '@nutui/icons-react-taro';
import NodePickerPopup, { CalculatorIcon, formatMass, formatPower, formatHeat, formatCalories, formatSolvedCount } from '@/components/lp/NodePickerPopup';
import NodeEditPopup from '@/components/lp/NodeEditPopup';
import GlobalSvgFilters from '@/components/ui/GlobalSvgFilters';
import { useCalculatorData } from '@/contexts/CalculatorDataContext';
import { useLPPlan } from '@/contexts/LPPlanContext';
import { transValue, useUnit } from '@/contexts/UnitContext';
import { resolveNodeFlows } from '@/lib/lp-solver';
import { RESOURCE_CALORIES, RESOURCE_HEAT, RESOURCE_POWER } from '@/types/calculator';
import type { ResourceConstraintMode } from '@/types/calculator';
import { sharedMessage } from '@/types/data';

import './index.scss';

const constraintLabels: Record<ResourceConstraintMode, string> = {
  free: '不限',
  non_negative: '≥0',
  zero: '=0',
};
const timeUnits = ['秒', '周期'] as const;

export default function Index() {
  useShareAppMessage(() => sharedMessage);
  const { dataset, loading, error, refresh } = useCalculatorData();
  const plan = useLPPlan();
  const { activeProject, projects, solution } = plan;
  const { timeUnit, setTimeUnit } = useUnit();
  const [showNodePicker, setShowNodePicker] = useState(false);
  const [editingId, setEditingId] = useState<string>();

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
    Object.keys(resolveNodeFlows(definition, node)).forEach((id) => resourceIds.add(id));
  }
  const materials = [...resourceIds]
    .map((id) => dataset.resources[id])
    .filter((resource) => resource?.kind === 'mass')
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  const suffix = timeUnit === '秒' ? 's' : timeUnit;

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
        <Text className='lp-constraint'>{constraintLabels[mode]}</Text>
      </View>
    );
  }

  return (
    <View className='page lp-page'>
      <GlobalSvgFilters extraFilterIds={filterIds} />
      <View className='lp-panel'>
        <View className='lp-section-header'>
          <Text className='lp-heading'>方案</Text>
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

      <View className='lp-panel lp-balance'>
        <View className='lp-section-header'>
          <Text className='lp-heading'>资源平衡与约束</Text>
          {solution.status === 'optimal' && <Text className='lp-optimal'>已平衡</Text>}
        </View>
        {solution.status !== 'optimal' && <View className='lp-diagnostic'>{solution.diagnostics || '求解失败'}</View>}
        {materials.length > 0 && (
          <View className='lp-grid lp-materials'>
            {materials.map(({ id, name }) => {
              const rate = solution.netFlows[id] ?? 0;
              return balanceCell(id, name, rate, `${formatMass(transValue(rate, timeUnit))}/${suffix}`);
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
        </Cell.Group>
      </View>

      {showNodePicker && (
        <NodePickerPopup nodes={dataset.nodes} categoryIcons={dataset.categoryIcons}
          onClose={() => setShowNodePicker(false)}
          onAdd={(definition) => {
            plan.addNode(definition);
            setShowNodePicker(false);
          }}
        />
      )}
      {editing?.definition && (
        <NodeEditPopup definition={editing.definition} node={editing.node}
          solvedValue={solution.nodeValues[editing.node.id]?.value}
          onChange={(patch) => plan.updateNode(editing.node.id, patch)}
          onRemove={() => {
            plan.removeNode(editing.node.id);
            setEditingId(undefined);
          }}
          onClose={() => setEditingId(undefined)}
        />
      )}
      {process.env.TARO_ENV === 'weapp' && <AdCustom unitId='adunit-1f8971b0756777eb' adIntervals={30} />}
    </View>
  );
}
