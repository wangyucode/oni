import { solve } from 'yalps';
import type {
  CalcDatasetV4,
  CalcNodeDef,
  LPNodeInstance,
  LPProject,
  LPSolveResult,
} from '../../types/calculator';
import { RESOURCE_CALORIES, RESOURCE_HEAT, RESOURCE_POWER } from '../../types/calculator';

const FLOAT_ZERO = 1e-7;

export interface LPSolverOptions { calorieBurnMultiplier?: number; bionicDeltaWatts?: number }

export function resolveNodeFlows(nodeDef: CalcNodeDef, instance: LPNodeInstance, options: LPSolverOptions = {}): Record<string, number> {
  const flows = { ...nodeDef.flows };
  let totalScale = 1;
  let totalBonus = 0;
  let totalTinkerScale = 1;
  let metabolismScale = 1, shearScale = 1, happyScale = 1, surplusScale = 1;
  const surplus: Record<string, number>[] = [];
  const costs: { resourceId: string; ratePerUnit: number }[] = [];
  for (const group of nodeDef.variants ?? []) {
    const option = group.options.find(({ key }) => key === instance.variantSelections[group.key]) ?? group.options[0];
    for (const [resource, delta] of Object.entries(option?.deltaFlows ?? {})) {
      flows[resource] = (flows[resource] ?? 0) + delta;
    }
    totalScale *= option?.growthScale ?? 1;
    totalBonus += option?.growthBonus ?? 0;
    totalTinkerScale *= option?.tinkerScale ?? 1;
    metabolismScale *= option?.metabolismScale ?? 1;
    shearScale *= option?.shearScale ?? 1;
    happyScale *= option?.happyScale ?? 1;
    surplusScale *= option?.surplusScale ?? 1;
    if (option?.surplusDeltaFlows) surplus.push(option.surplusDeltaFlows);
    if (option?.tinkerCost) costs.push(option.tinkerCost);
  }
  for (const id of nodeDef.growthFlows ?? []) if (flows[id]) flows[id] *= totalScale * (1 + totalBonus);
  for (const id of nodeDef.scaleOnlyFlows ?? []) if (flows[id]) flows[id] *= totalScale;
  for (const [id, rate] of Object.entries(nodeDef.fixedFlows ?? {})) flows[id] = (flows[id] ?? 0) - rate;
  for (const [ids, scale] of [[nodeDef.metabolismFlows, metabolismScale], [nodeDef.shearFlows, shearScale], [nodeDef.happyFlows, happyScale]] as const) {
    for (const id of ids ?? []) if (flows[id]) flows[id] *= scale;
  }
  for (const [id, rate] of Object.entries(nodeDef.fixedFlows ?? {})) flows[id] = (flows[id] ?? 0) + rate;
  if (totalTinkerScale > 0) for (const cost of costs) {
    flows[cost.resourceId] = (flows[cost.resourceId] ?? 0) + cost.ratePerUnit * totalTinkerScale;
  }
  for (const delta of surplus) for (const [id, rate] of Object.entries(delta)) flows[id] = (flows[id] ?? 0) + rate * surplusScale;
  for (const [id, rate] of Object.entries(flows)) if (Math.abs(rate) < FLOAT_ZERO) delete flows[id];
  if (nodeDef.category === 'duplicant') {
    if (flows[RESOURCE_CALORIES] < 0) flows[RESOURCE_CALORIES] *= options.calorieBurnMultiplier ?? 1;
    if (flows[RESOURCE_POWER] < 0) flows[RESOURCE_POWER] = Math.min(0, flows[RESOURCE_POWER] - (options.bionicDeltaWatts ?? 0));
  }
  return flows;
}

export function solveLPPlan(dataset: CalcDatasetV4, project: LPProject, options: LPSolverOptions = {}): LPSolveResult {
  const definitions = new Map(dataset.nodes.map((node) => [node.id, node]));
  const netFlows: Record<string, number> = {};
  const nodeValues: LPSolveResult['nodeValues'] = Object.create(null);
  const solveFlows = new Map<string, Record<string, number>>();
  const involved = new Set(Object.keys(project.resourceConstraints));
  const edibleVariables = new Set<string>();

  function addFlows(flows: Record<string, number>, count: number) {
    for (const [resource, rate] of Object.entries(flows)) {
      netFlows[resource] = (netFlows[resource] ?? 0) + rate * count;
    }
  }

  function result(status: LPSolveResult['status'], diagnostics?: string): LPSolveResult {
    return {
      status,
      nodeValues,
      netFlows,
      totals: {
        power: netFlows[RESOURCE_POWER] ?? 0,
        heat: netFlows[RESOURCE_HEAT] ?? 0,
        calories: netFlows[RESOURCE_CALORIES] ?? 0,
      },
      diagnostics,
    };
  }

  for (const instance of project.nodes) {
    const definition = definitions.get(instance.nodeId);
    const flows = definition ? resolveNodeFlows(definition, instance, options) : {};
    Object.keys(flows).forEach((id) => involved.add(id));
    if (instance.mode === 'solve') {
      solveFlows.set(instance.id, flows);
    } else {
      const value = instance.count;
      if (!Number.isSafeInteger(value) || value < 1) return result('error', `${definition?.name ?? instance.nodeId}的固定数量必须是正整数`);
      nodeValues[instance.id] = { value };
      addFlows(flows, value);
    }
  }

  const constraints: Record<string, { min?: number; equal?: number }> = {};
  for (const foodId of involved) {
    const calories = dataset.resources[foodId]?.caloriesPerUnit ?? 0;
    if (calories <= 0 || project.disabledEdibles?.includes(foodId)) continue;
    const id = `eat:${foodId}`;
    edibleVariables.add(id);
    solveFlows.set(id, { [foodId]: -1, [RESOURCE_CALORIES]: calories });
    if (!project.resourceConstraints[foodId] || project.resourceConstraints[foodId] === 'free') {
      constraints[foodId] = { min: Math.min(0, -(netFlows[foodId] ?? 0)) };
    }
  }
  const missingFlows: string[] = [];
  for (const [resource, mode] of Object.entries(project.resourceConstraints)) {
    if (mode === 'free') continue;
    const net = netFlows[resource] ?? 0;
    constraints[resource] = mode === 'zero' ? { equal: -net } : { min: -net };
    const needsProduction = net < -FLOAT_ZERO;
    const needsConsumption = mode === 'zero' && net > FLOAT_ZERO;
    if (!needsProduction && !needsConsumption) continue;

    const direction = needsProduction ? 1 : -1;
    if (![...solveFlows.values()].some((flows) => (flows[resource] ?? 0) * direction > 0)) {
      const name = dataset.resources[resource]?.name ?? resource;
      missingFlows.push(`${name}缺少可${needsProduction ? '产出' : '消耗'}该资源的待求解节点`);
    }
  }

  if (missingFlows.length) return result('infeasible', missingFlows.join('\n'));
  if (!solveFlows.size) return result('optimal');

  const variables = new Map<string, Record<string, number>>();
  for (const [id, flows] of solveFlows) {
    const coefficients = { __obj__: edibleVariables.has(id) ? 1e-6 : 1 };
    for (const resource of Object.keys(constraints)) {
      if (flows[resource]) coefficients[resource] = flows[resource];
    }
    variables.set(id, coefficients);
  }

  try {
    const solution = solve({ direction: 'minimize', objective: '__obj__', variables, constraints }, { precision: 1e-12 });
    if (solution.status === 'infeasible') {
      const diagnosticVariables = new Map<string, Record<string, number>>();
      for (const [id, coefficients] of variables) diagnosticVariables.set(id, { ...coefficients, __obj__: 0 });
      const relaxations: { id: string; resource: string; direction: '产出' | '消耗'; available: boolean }[] = [];
      for (const [resource, constraint] of Object.entries(constraints)) {
        for (const direction of constraint.equal === undefined ? ['产出'] as const : ['产出', '消耗'] as const) {
          const production = direction === '产出';
          const available = [...solveFlows.values()].some((flows) => (flows[resource] ?? 0) * (production ? 1 : -1) > 0);
          const id = `__${production ? 'deficit' : 'surplus'}__:${resource}`;
          diagnosticVariables.set(id, { __obj__: available ? 1000 : 1, [resource]: production ? 1 : -1 });
          relaxations.push({ id, resource, direction, available });
        }
      }
      try {
        const diagnostic = solve({ direction: 'minimize', objective: '__obj__', variables: diagnosticVariables, constraints }, { precision: 1e-12 });
        const values = new Map(diagnostic.variables);
        const messages = diagnostic.status === 'optimal' ? relaxations.filter(({ id }) => (values.get(id) ?? 0) > FLOAT_ZERO).map(({ resource, direction, available }) => {
          const name = dataset.resources[resource]?.name ?? resource;
          return available ? `${name}无法与其他约束同时满足（请检查产耗比例或放宽约束）` : `${name}缺少可${direction}该资源的转换节点`;
        }) : [];
        if (messages.length) return result('infeasible', messages.join('\n'));
      } catch {
        // The original infeasible result remains valid if diagnosis fails.
      }
      return result('infeasible', '无解：无法同时满足所有资源约束。');
    }
    if (solution.status === 'unbounded') return result('unbounded', '问题无界。');
    if (solution.status !== 'optimal') return result('error', `求解器异常：${solution.status}`);

    const solvedValues = new Map(solution.variables);
    for (const [id, flows] of solveFlows) {
      const value = Math.max(0, solvedValues.get(id) ?? 0);
      if (!edibleVariables.has(id)) nodeValues[id] = { value };
      addFlows(flows, value);
    }

    for (const resource of Object.keys(netFlows)) {
      if (Math.abs(netFlows[resource]) < FLOAT_ZERO) netFlows[resource] = 0;
    }
    return result('optimal');
  } catch (error) {
    return result('error', `求解器异常：${String(error)}`);
  }
}
