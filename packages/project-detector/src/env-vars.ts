import { open } from 'node:fs/promises';
import path from 'node:path';

const EXAMPLE_FILES = ['.env.example', '.env.sample', '.env.template', 'env.example'];
const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.vue',
  '.svelte',
  '.astro',
  '.py',
  '.php',
]);
const MAX_ENV_NAMES = 300;
const MAX_SCAN_FILES = 300;
const MAX_FILE_BYTES = 256 * 1024;
const ENV_NAME = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;

async function readFileLimited(file: string, maxBytes: number): Promise<string | undefined> {
  let handle;
  try {
    handle = await open(file, 'r');
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } catch {
    return undefined;
  } finally {
    await handle?.close();
  }
}

// Reads only variable names. Plain .env files (which hold real secrets) are never opened.
export async function collectEnvVarNames(root: string, files: readonly string[]): Promise<string[]> {
  const names = new Set<string>();

  for (const exampleFile of EXAMPLE_FILES) {
    if (!files.includes(exampleFile)) continue;
    const contents = await readFileLimited(path.join(root, exampleFile), MAX_FILE_BYTES);
    if (contents === undefined) continue;
    for (const line of contents.split(/\r?\n/)) {
      const match = ENV_NAME.exec(line);
      if (match?.[1] !== undefined) names.add(match[1]);
    }
  }

  let scanned = 0;
  for (const file of files) {
    if (scanned >= MAX_SCAN_FILES) break;
    if (!CODE_EXTENSIONS.has(path.extname(file).toLowerCase())) continue;
    const contents = await readFileLimited(path.join(root, file), MAX_FILE_BYTES);
    if (contents === undefined) continue;
    scanned += 1;

    for (const match of contents.matchAll(/process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
      if (match[1] !== undefined) names.add(match[1]);
    }
    for (const match of contents.matchAll(/import\.meta\.env\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
      if (match[1] !== undefined) names.add(match[1]);
    }
  }

  return [...names].sort().slice(0, MAX_ENV_NAMES);
}
