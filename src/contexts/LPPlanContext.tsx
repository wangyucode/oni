import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import Taro from '@tarojs/taro';
import { solveLPPlan } from '@/lib/lp-solver';
import type { CalcNodeDef, LPNodeInstance, LPProject, LPSolveResult, ResourceConstraintMode } from '@/types/calculator';
import { useCalculatorData } from './CalculatorDataContext';

type NodePatch = Partial<Omit<LPNodeInstance, 'id' | 'nodeId'>>;

interface PlanState {
  projects: LPProject[];
  activeProjectId: string;
}

interface LPPlanContextValue extends PlanState {
  activeProject: LPProject;
  solution: LPSolveResult;
  addProject: () => void;
  removeProject: (projectId: string) => void;
  switchProject: (projectId: string) => void;
  clearProject: () => void;
  addNode: (nodeDef: CalcNodeDef) => void;
  updateNode: (instanceId: string, patch: NodePatch) => void;
  removeNode: (instanceId: string) => void;
  cycleResourceConstraint: (resourceId: string) => void;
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
    if (saved?.projects?.length) {
      const active = saved.projects.find(({ id }) => id === saved.activeProjectId) ?? saved.projects[0];
      const projects = saved.projects.map((project) => ({
        ...project,
        nodes: project.nodes.map(({ id, nodeId, mode, count, variantSelections, customRate }) => ({
          id, nodeId, mode, variantSelections, customRate,
          count: Number.isFinite(count) ? Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.round(count))) : 1,
        })),
      }));
      return { projects, activeProjectId: active.id };
    }
  } catch {
    // Start a fresh plan if local storage is unavailable.
  }
  const project = createProject();
  return { projects: [project], activeProjectId: project.id };
}

export function useLPPlan() {
  const value = useContext(LPPlanContext);
  if (!value) throw new Error('useLPPlan 必须在 LPPlanProvider 内使用');
  return value;
}

export function LPPlanProvider({ children }: { children: ReactNode }) {
  const { dataset } = useCalculatorData();
  const [state, setState] = useState(readState);
  const activeProject = state.projects.find(({ id }) => id === state.activeProjectId) ?? state.projects[0];
  const solution = useMemo<LPSolveResult>(() => dataset
    ? solveLPPlan(dataset, activeProject)
    : { status: 'error', nodeValues: {}, netFlows: {}, totals: { power: 0, heat: 0, calories: 0 }, diagnostics: '计算器数据尚未就绪' },
  [dataset, activeProject]);

  useEffect(() => {
    try {
      Taro.setStorageSync(STORAGE_KEY, state);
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

  function updateNode(instanceId: string, patch: NodePatch) {
    if (patch.count !== undefined && (!Number.isSafeInteger(patch.count) || patch.count < 1)) return;
    updateProject((project) => ({
      ...project,
      nodes: project.nodes.map((node) => node.id === instanceId ? {
        ...node,
        ...patch,
        variantSelections: { ...node.variantSelections, ...patch.variantSelections },
      } : node),
    }));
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
    addProject: () => setState((current) => {
      let number = 1;
      while (current.projects.some(({ name }) => name === `方案${number}`)) number++;
      const project = createProject(`方案${number}`);
      return { projects: [...current.projects, project], activeProjectId: project.id };
    }),
    removeProject: (projectId) => {
      const fallback = createProject();
      setState((current) => {
        const remaining = current.projects.filter(({ id }) => id !== projectId);
        const projects = remaining.length ? remaining : [fallback];
        return {
          projects,
          activeProjectId: current.activeProjectId === projectId ? projects[0].id : current.activeProjectId,
        };
      });
    },
    switchProject: (projectId) => setState((current) => current.projects.some(({ id }) => id === projectId)
      ? { ...current, activeProjectId: projectId }
      : current),
    clearProject: () => updateProject((project) => ({ ...project, nodes: [], resourceConstraints: {} })),
    addNode: (definition) => {
      const mode = definition.category === 'duplicant' ? 'fixed' : 'solve';
      const selections = Object.fromEntries((definition.variants ?? [])
        .filter((group) => group.options.length)
        .map((group) => [group.key, group.options[0].key]));
      const node = createNode(definition.id, mode, selections);
      updateProject((project) => ({ ...project, nodes: [...project.nodes, node] }));
    },
    updateNode,
    removeNode: (instanceId) => updateProject((project) => ({
      ...project,
      nodes: project.nodes.filter(({ id }) => id !== instanceId),
    })),
    cycleResourceConstraint,
  };

  return <LPPlanContext.Provider value={value}>{children}</LPPlanContext.Provider>;
}
