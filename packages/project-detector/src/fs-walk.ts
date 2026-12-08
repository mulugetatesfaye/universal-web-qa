import { readdir } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_IGNORED_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.astro',
  'coverage',
  '.cache',
  '.turbo',
  '.venv',
  'venv',
  '__pycache__',
  'vendor',
  'target',
  '.idea',
  '.vscode',
]);

export interface WalkLimits {
  maxFiles?: number;
  maxDepth?: number;
}

export interface WalkResult {
  files: string[];
  truncated: boolean;
}

const DEFAULT_MAX_FILES = 5_000;
const DEFAULT_MAX_DEPTH = 12;

export async function walkProject(root: string, limits: WalkLimits = {}): Promise<WalkResult> {
  const maxFiles = limits.maxFiles ?? DEFAULT_MAX_FILES;
  const maxDepth = limits.maxDepth ?? DEFAULT_MAX_DEPTH;
  const files: string[] = [];

  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (queue.length > 0) {
    const next = queue.shift();
    if (next === undefined) break;
    const { dir, depth } = next;
    if (depth > maxDepth) return { files, truncated: true };

    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
        queue.push({ dir: path.join(dir, entry.name), depth: depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;

      const relative = path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/');
      files.push(relative);
      if (files.length >= maxFiles) return { files, truncated: true };
    }
  }

  return { files, truncated: false };
}
