import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const v4ExportDir = join(root, '.cache/oni-v4-export');
export const v4ExportManifestPath = join(v4ExportDir, 'export-manifest.json');
export const codexExportPath = join(v4ExportDir, 'codex-export.json');
export const v4ImagesDir = join(v4ExportDir, 'images');
export const workDir = join(root, '.cache/oni-v4-work');
export const distDir = join(root, 'dist-v4');
export const wikiDir = join(distDir, 'wiki');
