import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface PackageJsonSummary {
  name: string | undefined;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  packageManager: string | undefined;
  enginesNode: string | undefined;
}

export interface PackageJsonReadResult {
  exists: boolean;
  summary: PackageJsonSummary;
  warning?: string;
}

const EMPTY_SUMMARY: PackageJsonSummary = {
  name: undefined,
  scripts: {},
  dependencies: {},
  devDependencies: {},
  packageManager: undefined,
  enginesNode: undefined,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') result[key] = entry;
  }
  return result;
}

export async function readPackageJson(root: string): Promise<PackageJsonReadResult> {
  let contents: string;
  try {
    contents = await readFile(path.join(root, 'package.json'), 'utf8');
  } catch {
    return { exists: false, summary: EMPTY_SUMMARY };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    return {
      exists: true,
      summary: EMPTY_SUMMARY,
      warning: 'package.json could not be parsed; dependency-based detection was skipped.',
    };
  }

  if (!isRecord(parsed)) {
    return {
      exists: true,
      summary: EMPTY_SUMMARY,
      warning: 'package.json does not contain a JSON object; dependency-based detection was skipped.',
    };
  }

  const engines = isRecord(parsed.engines) ? parsed.engines : {};
  return {
    exists: true,
    summary: {
      name: typeof parsed.name === 'string' && parsed.name.length > 0 ? parsed.name : undefined,
      scripts: stringRecord(parsed.scripts),
      dependencies: stringRecord(parsed.dependencies),
      devDependencies: stringRecord(parsed.devDependencies),
      packageManager: typeof parsed.packageManager === 'string' ? parsed.packageManager : undefined,
      enginesNode: typeof engines.node === 'string' ? engines.node : undefined,
    },
  };
}
