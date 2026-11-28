import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distDir, v4ImagesDir, wikiDir, workDir } from './lib/paths.mjs';

const localUv = join(homedir(), '.local/bin/uv');
const uv = process.env.UV_BIN || (existsSync(localUv) ? localUv : 'uv');
const result = spawnSync(uv, [
  'run', '--with', 'pillow', 'python3',
  fileURLToPath(new URL('./optimize_images.py', import.meta.url)),
  v4ImagesDir, join(distDir, 'images'),
  join(wikiDir, 'manifest.json'), join(workDir, 'image-report.json'),
], { stdio: 'inherit' });

if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
