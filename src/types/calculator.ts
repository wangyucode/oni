// V4 LP Calculator type definitions

export type ResourceKind = 'mass' | 'kcal' | 'power' | 'heat' | 'count';
export const LP_STORAGE_VERSION = 1;

export interface CalcIcon {
  file: string;
  tintHex?: string | null;
}

export interface CalcResource {
  id: string;
  name: string;
  kind: ResourceKind;
  phase?: 'solid' | 'liquid' | 'gas';
  icon?: CalcIcon;
  caloriesPerUnit?: number; // kcal per unit (for food items)
}

export interface CalcNodeVariantGroup {
  /** variant group key, e.g. "mode", "diet", "trait" */
  key: string;
  label: string;
  options: CalcNodeVariantOption[];
}

export interface CalcNodeVariantOption {
  key: string;
  label: string;
  /** delta flows to merge with base flows */
  deltaFlows: Record<string, number>;
  growthScale?: number;
  growthBonus?: number;
  tinkerScale?: number;
  metabolismScale?: number;
  shearScale?: number;
  happyScale?: number;
  surplusScale?: number;
  surplusDeltaFlows?: Record<string, number>;
  tinkerCost?: { resourceId: string; ratePerUnit: number };
}

export interface CalcNodeDef {
  id: string;
  category: 'duplicant' | 'building' | 'recipe' | 'plant' | 'critter' | 'geyser' | 'phase';
  subCategory: string;
  name: string;
  dlc: string[];
  icon?: CalcIcon;
  /** Base resource flows: positive=produce, negative=consume, unit = kind's base unit/s */
  flows: Record<string, number>;
  fixedFlows?: Record<string, number>;
  metabolismFlows?: string[];
  shearFlows?: string[];
  happyFlows?: string[];
  growthFlows?: string[];
  scaleOnlyFlows?: string[];
  variants?: CalcNodeVariantGroup[];
  customRate?: {
    resourceId: string;
    defaultValue: number;
    min: number;
    max: number;
    unit: string;
  };
}

export interface CalcDatasetV4 {
  schemaVersion: 4;
  buildVersion: string;
  gameVersion?: string;
  resources: Record<string, CalcResource>;
  difficulty: {
    calorieBurn: { id: string; label: string; tooltip: string; multiplier: number }[];
    bionicWattage: { id: string; label: string; tooltip: string; deltaWatts: number }[];
  };
  categoryIcons: Partial<Record<CalcNodeDef['category'], Record<string, CalcIcon>>>;
  nodes: CalcNodeDef[];
}

// ---- LP Plan types ----

export type ResourceConstraintMode = 'free' | 'non_negative' | 'zero';

export interface LPNodeInstance {
  id: string;
  nodeId: string;
  mode: 'fixed' | 'solve';
  count: number; // Positive integer used in fixed mode
  variantSelections: Record<string, string>; // variantGroupKey -> selectedOptionKey
  customRate?: number;   // override for geyser custom rate
}

export interface LPProject {
  id: string;
  name: string;
  nodes: LPNodeInstance[];
  resourceConstraints: Record<string, ResourceConstraintMode>;
  disabledEdibles?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface LPSolveResultNode {
  value: number;
}

export interface LPSolveResult {
  status: 'optimal' | 'infeasible' | 'unbounded' | 'error';
  nodeValues: Record<string, LPSolveResultNode>;
  netFlows: Record<string, number>;
  totals: {
    power: number;
    heat: number;
    calories: number;
  };
  diagnostics?: string;
}

// ---- Constants ----

export const CALC_V4_DATA_PATH = '/upload/oni/v4/calculator/nodes.json';

export const RESOURCE_POWER = '__power__';
export const RESOURCE_HEAT = '__heat__';
export const RESOURCE_CALORIES = '__calories__';

export const SPECIAL_RESOURCE_IDS = [RESOURCE_POWER, RESOURCE_HEAT, RESOURCE_CALORIES];
