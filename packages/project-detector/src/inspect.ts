import { stat } from 'node:fs/promises';
import path from 'node:path';
import { projectProfileSchema, type ProjectProfile } from '@uwqa/schemas';
import { ExecutionError, NotFoundError } from '@uwqa/shared';
import { collectEnvVarNames } from './env-vars.js';
import { detectFramework } from './frameworks.js';
import { walkProject, type WalkLimits } from './fs-walk.js';
import {
  collectApiSpecs,
  collectAuthReferences,
  collectCiWorkflows,
  collectDataReferences,
  collectLanguages,
  collectSourceDirs,
  collectTestFrameworks,
  collectTestPaths,
  detectPackageManager,
  detectRuntime,
} from './metadata.js';
import { readPackageJson } from './package-json.js';
import { extractRouteHints } from './routes.js';

export interface InspectProjectOptions {
  root: string;
  limits?: WalkLimits;
  now?: () => Date;
}

export async function inspectProject(options: InspectProjectOptions): Promise<ProjectProfile> {
  const root = path.resolve(options.root);

  let stats;
  try {
    stats = await stat(root);
  } catch {
    throw new NotFoundError(`Project directory not found: ${root}`);
  }
  if (!stats.isDirectory()) {
    throw new NotFoundError(`Project path is not a directory: ${root}`);
  }

  const walk = await walkProject(root, options.limits);
  const pkg = await readPackageJson(root);
  const framework = detectFramework({ packageJson: pkg.summary, files: walk.files });
  const routeHints = extractRouteHints(framework.id, walk.files);
  const envVarNames = await collectEnvVarNames(root, walk.files);

  const warnings: string[] = [];
  if (pkg.warning !== undefined) warnings.push(pkg.warning);
  if (walk.truncated) {
    warnings.push(`File scan was truncated after ${walk.files.length} files; detection results are incomplete.`);
  }
  if (framework.id === 'unknown') {
    warnings.push(
      'Framework could not be identified; a generic fallback profile was produced. Runtime discovery will require a base URL or manual route configuration.',
    );
  }
  if (framework.id !== 'unknown' && routeHints.length === 0) {
    warnings.push(
      'No routes were derived from static source inspection for this framework; the route inventory is likely incomplete.',
    );
  }
  warnings.push(
    'Route hints are static heuristics only. Dynamic, authentication-gated or client-generated routes were not inspected.',
  );

  const runtime = detectRuntime(walk.files, pkg.summary);
  const packageManager = detectPackageManager(walk.files, pkg.summary);

  const candidate = {
    schemaVersion: 1,
    root,
    ...(pkg.summary.name === undefined ? {} : { name: pkg.summary.name }),
    framework,
    languages: collectLanguages(walk.files, pkg.summary),
    ...(runtime === undefined ? {} : { runtime }),
    ...(packageManager === undefined ? {} : { packageManager }),
    scripts: pkg.summary.scripts,
    sourceDirs: collectSourceDirs(walk.files),
    routeHints,
    routeInventoryComplete: false,
    apiSpecs: collectApiSpecs(walk.files),
    envVarNames,
    authReferences: collectAuthReferences(walk.files, pkg.summary),
    dataReferences: collectDataReferences(walk.files, pkg.summary),
    ciWorkflows: collectCiWorkflows(walk.files),
    testFrameworks: collectTestFrameworks(walk.files, pkg.summary),
    testPaths: collectTestPaths(walk.files),
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    warnings,
  };

  const parsed = projectProfileSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ExecutionError('Internal error: discovered project profile failed validation', {
      cause: parsed.error,
    });
  }
  return parsed.data;
}
