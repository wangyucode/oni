import type { Page, Section, Widgets } from './data';

import { resolveWikiImageUrl as resolveImageUrl } from './wiki-url.mjs';

export { normalizeWikiLink, WIKI_V4_BASE_PATH } from './wiki-url.mjs';

export interface WikiManifestV4 {
  schemaVersion: 4;
  buildVersion: string;
  gamePath: string;
  gameBuild: string | null;
  generatedAt: string;
  counts: { pages: number; searchItems: number; elements: number };
  imageBaseUrl: string;
  defaultImageExt: 'png' | 'webp';
  tintedPngImages: string[];
  categories: { id: string; count: number }[];
}

export interface WikiSearchItemV4 {
  slug: string;
  link: string;
  title: string;
  category: string;
  icon: string;
  style: string;
  keywords: string[];
}

export interface WikiElementPropertiesV4 {
  state: string;
  specificHeatCapacity?: number;
  thermalConductivity?: number;
  lowTemp?: number;
  highTemp?: number;
  lowTempTransitionTarget?: string;
  lowTempTransitionTargetName?: string;
  highTempTransitionTarget?: string;
  highTempTransitionTargetName?: string;
  molarMass?: number;
}

export interface WikiPageMetaV4 {
  slug: string;
  category: string;
  elementId?: string;
  dlc?: string;
  updatedAt?: string;
  element?: WikiElementPropertiesV4;
}

export type WikiWidgetV4 = Widgets;

export interface WikiSectionV4 extends Section {
  widgets: WikiWidgetV4[];
}

export interface WikiPageV4 extends Page {
  sections: WikiSectionV4[];
  meta?: WikiPageMetaV4;
}

export function resolveWikiImageUrl(
  originBase: string,
  rawIconPath: string,
  manifest?: WikiManifestV4 | null,
): string {
  return resolveImageUrl(originBase, rawIconPath, manifest);
}
