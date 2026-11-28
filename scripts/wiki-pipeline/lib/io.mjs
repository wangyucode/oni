import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function listFiles(dir, recursive = false) {
  try {
    const files = await readdir(dir, { withFileTypes: true, recursive });
    return files.filter(file => file.isFile()).map(file => join(file.parentPath, file.name)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function writeJson(path, data) {
  await writeFile(path, JSON.stringify(data) + '\n');
}
