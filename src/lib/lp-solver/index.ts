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

export function resolveNodeFlows(nodeDef: CalcNodeDef, instance: LPNodeInstance): Record<string, number> {
  const flows = { ...nodeDef.flows };
  for (const group of nodeDef.variants ?? []) {
    const option = group.options.find(({ key }) => key === instance.variantSelections[group.key]);
    for (const [resource, delta] of Object.entries(option?.deltaFlows ?? {})) {
      flows[resource] = (flows[resource] ?? 0) + delta;
      if (Math.abs(flows[resource]) < FLOAT_ZERO) delete flows[resource];
    }
  }
  return flows;
}

export function solveLPPlan(dataset: CalcDatasetV4, project: LPProject): LPSolveResult {
  const definitions = new Map(dataset.nodes.map((node) => [node.id, node]));
  const netFlows: Record<string, number> = {};
  const nodeValues: LPSolveResult['nodeValues'] = Object.create(null);
  const solveFlows = new Map<string, Record<string, number>>();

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
    const flows = definition ? resolveNodeFlows(definition, instance) : {};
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
    const coefficients = { __obj__: 1 };
    for (const resource of Object.keys(constraints)) {
      if (flows[resource]) coefficients[resource] = flows[resource];
    }
    variables.set(id, coefficients);
  }

  try {
    const solution = solve({ direction: 'minimize', objective: '__obj__', variables, constraints }, { precision: 1e-12 });
    if (solution.status === 'infeasible') return result('infeasible', '无解：无法同时满足所有资源约束。');
    if (solution.status === 'unbounded') return result('unbounded', '问题无界。');
    if (solution.status !== 'optimal') return result('error', `求解器异常：${solution.status}`);

    const solvedValues = new Map(solution.variables);
    for (const [id, flows] of solveFlows) {
      const value = Math.max(0, solvedValues.get(id) ?? 0);
      nodeValues[id] = { value };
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
