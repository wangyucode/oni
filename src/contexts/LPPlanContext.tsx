import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import Taro from '@tarojs/taro';
import { solveLPPlan } from '@/lib/lp-solver';
import { LP_STORAGE_VERSION } from '@/types/calculator';
import type { CalcNodeDef, LPNodeInstance, LPProject, LPSolveResult, ResourceConstraintMode } from '@/types/calculator';
import { useCalculatorData } from './CalculatorDataContext';

type NodePatch = Partial<Omit<LPNodeInstance, 'id' | 'nodeId'>>;

type NodeConfig = { definition: CalcNodeDef; mode: LPNodeInstance['mode']; count: number; variantSelections: Record<string, string> };
export type MergeResult = { merged: boolean; targetId: string; mode: LPNodeInstance['mode']; count: number };

function normalizeSelections(definition: CalcNodeDef, selections: Record<string, string>) {
  return Object.fromEntries((definition.variants ?? []).filter((group) => group.options.length).map((group) => [
    group.key, group.options.some((option) => option.key === selections?.[group.key]) ? selections[group.key] : group.options[0].key,
  ]));
}

function matchingNode(definition: CalcNodeDef, node: LPNodeInstance, candidate: LPNodeInstance) {
  if (definition.category === 'geyser' || definition.customRate || node.customRate !== undefined || candidate.customRate !== undefined || node.nodeId !== candidate.nodeId) return false;
  return JSON.stringify(normalizeSelections(definition, node.variantSelections)) === JSON.stringify(normalizeSelections(definition, candidate.variantSelections));
}

function mergeNodes(target: LPNodeInstance, source: LPNodeInstance): LPNodeInstance {
  return target.mode === 'fixed' && source.mode === 'fixed'
    ? { ...target, count: Math.min(Number.MAX_SAFE_INTEGER, target.count + source.count) }
    : { ...target, mode: 'solve' };
}

interface PlanState {
  version: number;
  projects: LPProject[];
  activeProjectId: string;
}

interface LPPlanContextValue extends PlanState {
  activeProject: LPProject;
  solution: LPSolveResult;
  difficultyId: string;
  setDifficultyId: (id: string) => void;
  solverOptions: { calorieBurnMultiplier?: number; bionicDeltaWatts?: number };
  addProject: () => void;
  removeProject: (projectId: string) => void;
  switchProject: (projectId: string) => void;
  clearProject: () => void;
  addNode: (config: NodeConfig) => MergeResult;
  updateNode: (instanceId: string, patch: NodePatch) => MergeResult | undefined;
  removeNode: (instanceId: string) => void;
  cycleResourceConstraint: (resourceId: string) => void;
  toggleEdibleFood: (resourceId: string) => void;
}

const STORAGE_KEY = 'lp_projects_v4';
const LPPlanContext = createContext<LPPlanContextValue | null>(null);
const nextConstraint: Record<ResourceConstraintMode, ResourceConstraintMode> = {
  free: 'non_negative',
  non_negative: 'zero',
  zero: 'free',
};

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function createNode(nodeId: string, mode: LPNodeInstance['mode'], variantSelections = {}): LPNodeInstance {
  return { id: newId(), nodeId, mode, count: 1, variantSelections };
}

function createProject(name = '方案1'): LPProject {
  const now = Date.now();
  return {
    id: newId(),
    name,
    nodes: [{ ...createNode('duplicant:standard', 'fixed'), count: 3 }],
    resourceConstraints: {},
    createdAt: now,
    updatedAt: now,
  };
}

function readState(): PlanState {
  try {
    const saved = Taro.getStorageSync(STORAGE_KEY) as PlanState | undefined;
    if (saved && saved.version !== LP_STORAGE_VERSION) {
      Taro.removeStorageSync(STORAGE_KEY);
      Taro.showToast({ title: '存档版本已更新，已重置为默认方案', icon: 'none' });
    }
    if (saved?.projects?.length) {
      if (saved.version !== LP_STORAGE_VERSION) throw new Error('存档版本不匹配');
      const active = saved.projects.find(({ id }) => id === saved.activeProjectId) ?? saved.projects[0];
      const projects = saved.projects.map((project) => ({
        ...project,
        nodes: project.nodes.map(({ id, nodeId, mode, count, variantSelections, customRate }) => ({
          id, nodeId, mode, variantSelections, customRate,
          count: Number.isFinite(count) ? Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.round(count))) : 1,
        })),
      }));
      return { version: LP_STORAGE_VERSION, projects, activeProjectId: active.id };
    }
  } catch {
    // Start a fresh plan if local storage is unavailable.
  }
  const project = createProject();
  return { version: LP_STORAGE_VERSION, projects: [project], activeProjectId: project.id };
}

export function useLPPlan() {
  const value = useContext(LPPlanContext);
  if (!value) throw new Error('useLPPlan 必须在 LPPlanProvider 内使用');
  return value;
}

export function LPPlanProvider({ children }: { children: ReactNode }) {
  const { dataset } = useCalculatorData();
  const [state, setState] = useState(readState);
  const [difficultyId, setDifficultyId] = useState(() => {
    try { return (Taro.getStorageSync('lp_difficulty_v4') as string) || 'Default'; } catch { return 'Default'; }
  });
  useEffect(() => {
    if (dataset && !dataset.difficulty.calorieBurn.some(({ id }) => id === difficultyId)) setDifficultyId('Default');
  }, [dataset, difficultyId]);
  const solverOptions = useMemo(() => ({
    calorieBurnMultiplier: dataset?.difficulty.calorieBurn.find(({ id }) => id === difficultyId)?.multiplier,
    bionicDeltaWatts: dataset?.difficulty.bionicWattage.find(({ id }) => id === (difficultyId === 'Disabled' ? 'VeryEasy' : difficultyId))?.deltaWatts,
  }), [dataset, difficultyId]);
  useEffect(() => { try { Taro.setStorageSync('lp_difficulty_v4', difficultyId); } catch { /* Keep the setting in memory. */ } }, [difficultyId]);
  const activeProject = state.projects.find(({ id }) => id === state.activeProjectId) ?? state.projects[0];
  const solution = useMemo<LPSolveResult>(() => dataset
    ? solveLPPlan(dataset, activeProject, solverOptions)
    : { status: 'error', nodeValues: {}, netFlows: {}, totals: { power: 0, heat: 0, calories: 0 }, diagnostics: '计算器数据尚未就绪' },
  [dataset, activeProject, solverOptions]);

  useEffect(() => {
    try {
      Taro.setStorageSync(STORAGE_KEY, { ...state, version: LP_STORAGE_VERSION });
    } catch {
      // Keep the current plans usable if local storage is unavailable.
    }
  }, [state]);

  function updateProject(update: (project: LPProject) => LPProject) {
    const projectId = activeProject.id;
    const updatedAt = Date.now();
    setState((current) => ({
      ...current,
      projects: current.projects.map((project) => project.id === projectId
        ? { ...update(project), updatedAt }
        : project),
    }));
  }

  function updateNode(instanceId: string, patch: NodePatch): MergeResult | undefined {
    if (patch.count !== undefined && (!Number.isSafeInteger(patch.count) || patch.count < 1)) return;
    const node = activeProject.nodes.find(({ id }) => id === instanceId);
    if (!node) return;
    const updated = { ...node, ...patch, variantSelections: { ...node.variantSelections, ...patch.variantSelections } };
    const definition = dataset?.nodes.find(({ id }) => id === node.nodeId);
    const target = patch.variantSelections && definition && activeProject.nodes.find((other) => other.id !== instanceId && matchingNode(definition, updated, other));
    const kept = target ? mergeNodes(target, updated) : updated;
    updateProject((project) => ({ ...project, nodes: project.nodes
      .filter((item) => !target || item.id !== instanceId)
      .map((item) => item.id === kept.id ? kept : item) }));
    return { merged: !!target, targetId: kept.id, mode: kept.mode, count: kept.count };
  }

  function cycleResourceConstraint(resourceId: string) {
    updateProject((project) => {
      const resourceConstraints = { ...project.resourceConstraints };
      const mode = nextConstraint[resourceConstraints[resourceId] ?? 'free'];
      if (mode === 'free') delete resourceConstraints[resourceId];
      else resourceConstraints[resourceId] = mode;
      return { ...project, resourceConstraints };
    });
  }

  const value: LPPlanContextValue = {
    ...state,
    activeProject,
    solution,
    difficultyId, setDifficultyId, solverOptions,
    addProject: () => setState((current) => {
      let number = 1;
      while (current.projects.some(({ name }) => name === `方案${number}`)) number++;
      const project = createProject(`方案${number}`);
      return { ...current, projects: [...current.projects, project], activeProjectId: project.id };
    }),
    removeProject: (projectId) => {
      const fallback = createProject();
      setState((current) => {
        const remaining = current.projects.filter(({ id }) => id !== projectId);
        const projects = remaining.length ? remaining : [fallback];
        return {
          ...current,
          projects,
          activeProjectId: current.activeProjectId === projectId ? projects[0].id : current.activeProjectId,
        };
      });
    },
    switchProject: (projectId) => setState((current) => current.projects.some(({ id }) => id === projectId)
      ? { ...current, activeProjectId: projectId }
      : current),
    clearProject: () => updateProject((project) => ({ ...project, nodes: [], resourceConstraints: {}, disabledEdibles: [] })),
    addNode: ({ definition, mode, count, variantSelections }) => {
      const node = { ...createNode(definition.id, mode, normalizeSelections(definition, variantSelections)), count };
      const target = activeProject.nodes.find((other) => matchingNode(definition, node, other));
      const kept = target ? mergeNodes(target, node) : node;
      updateProject((project) => ({ ...project, nodes: target
        ? project.nodes.map((item) => item.id === target.id ? kept : item)
        : [...project.nodes, node] }));
      return { merged: !!target, targetId: kept.id, mode: kept.mode, count: kept.count };
    },
    updateNode,
    removeNode: (instanceId) => updateProject((project) => ({
      ...project,
      nodes: project.nodes.filter(({ id }) => id !== instanceId),
    })),
    cycleResourceConstraint,
    toggleEdibleFood: (resourceId) => updateProject((project) => {
      const disabled = project.disabledEdibles ?? [];
      return { ...project, disabledEdibles: disabled.includes(resourceId) ? disabled.filter((id) => id !== resourceId) : [...disabled, resourceId] };
    }),
  };

  return <LPPlanContext.Provider value={value}>{children}</LPPlanContext.Provider>;
}
