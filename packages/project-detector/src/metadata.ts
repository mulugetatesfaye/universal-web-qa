import path from 'node:path';
import type { PackageJsonSummary } from './package-json.js';

const LOCKFILES: ReadonlyArray<[string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['composer.lock', 'composer'],
  ['poetry.lock', 'poetry'],
  ['uv.lock', 'uv'],
];

const SOURCE_DIR_CANDIDATES = ['src', 'app', 'pages', 'components', 'lib', 'server', 'api', 'functions'];

const DEPENDENCY_LABELS: ReadonlyArray<[string, string]> = [
  ['vitest', 'vitest'],
  ['jest', 'jest'],
  ['@playwright/test', 'playwright-test'],
  ['playwright', 'playwright'],
  ['cypress', 'cypress'],
  ['mocha', 'mocha'],
  ['@testing-library/react', 'testing-library'],
];

const AUTH_DEPENDENCIES = [
  'next-auth',
  '@auth/core',
  '@auth/nextjs',
  'passport',
  '@clerk/nextjs',
  '@clerk/clerk-react',
  'lucia',
  'better-auth',
  'jsonwebtoken',
];

const DATA_DEPENDENCIES = [
  'prisma',
  '@prisma/client',
  'drizzle-orm',
  'mongoose',
  'sequelize',
  'knex',
  'typeorm',
  '@supabase/supabase-js',
  'firebase',
  'pg',
  'mysql2',
  'better-sqlite3',
  'ioredis',
  'redis',
];

function hasDependency(pkg: PackageJsonSummary, name: string): boolean {
  return Object.hasOwn(pkg.dependencies, name) || Object.hasOwn(pkg.devDependencies, name);
}

export function collectLanguages(files: readonly string[], pkg: PackageJsonSummary): string[] {
  const extensions = new Set(files.map((file) => path.extname(file).toLowerCase()));
  const languages: string[] = [];
  if (extensions.has('.ts') || extensions.has('.tsx')) languages.push('typescript');
  if (extensions.has('.js') || extensions.has('.jsx') || extensions.has('.mjs') || extensions.has('.cjs')) {
    languages.push('javascript');
  }
  if (extensions.has('.vue')) languages.push('vue');
  if (extensions.has('.svelte')) languages.push('svelte');
  if (extensions.has('.astro')) languages.push('astro');
  if (extensions.has('.py')) languages.push('python');
  if (extensions.has('.php')) languages.push('php');
  if (extensions.has('.go')) languages.push('go');
  if (extensions.has('.rs')) languages.push('rust');
  if (languages.length === 0 && pkg.name !== undefined) languages.push('javascript');
  return languages;
}

export function detectPackageManager(files: readonly string[], pkg: PackageJsonSummary): string | undefined {
  if (pkg.packageManager !== undefined) {
    const name = pkg.packageManager.split('@')[0];
    if (name !== undefined && name.length > 0) return name;
  }
  for (const [lockfile, manager] of LOCKFILES) {
    if (files.includes(lockfile)) return manager;
  }
  return undefined;
}

export function detectRuntime(files: readonly string[], pkg: PackageJsonSummary): string | undefined {
  if (pkg.enginesNode !== undefined) return `node ${pkg.enginesNode}`.slice(0, 64);
  if (files.includes('.nvmrc') || files.includes('.node-version')) return 'node';
  if (files.includes('composer.json')) return 'php';
  if (files.includes('pyproject.toml') || files.includes('manage.py') || files.includes('requirements.txt')) {
    return 'python';
  }
  if (files.includes('package.json')) return 'node';
  return undefined;
}

export function collectSourceDirs(files: readonly string[]): string[] {
  return SOURCE_DIR_CANDIDATES.filter((dir) => files.some((file) => file.startsWith(`${dir}/`)));
}

export function collectApiSpecs(files: readonly string[]): string[] {
  return files
    .filter(
      (file) =>
        /(^|\/)(openapi|swagger)(?:\.[^/]*)?\.(?:json|ya?ml)$/i.test(file) ||
        /(^|\/)api-spec\.(?:json|ya?ml)$/i.test(file),
    )
    .slice(0, 20);
}

export function collectCiWorkflows(files: readonly string[]): string[] {
  const known = new Set([
    '.gitlab-ci.yml',
    'Jenkinsfile',
    'azure-pipelines.yml',
    'azure-pipelines.yaml',
    'bitbucket-pipelines.yml',
  ]);
  return files
    .filter((file) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file) || known.has(file))
    .slice(0, 32);
}

export function collectTestFrameworks(files: readonly string[], pkg: PackageJsonSummary): string[] {
  const frameworks = new Set<string>();
  for (const [dependency, label] of DEPENDENCY_LABELS) {
    if (hasDependency(pkg, dependency)) frameworks.add(label);
  }
  for (const file of files) {
    if (!file.includes('/')) {
      if (/^playwright\.config\./.test(file)) frameworks.add('playwright-test');
      if (/^vitest\.config\./.test(file)) frameworks.add('vitest');
      if (/^jest\.config\./.test(file)) frameworks.add('jest');
      if (/^cypress\.config\./.test(file)) frameworks.add('cypress');
    }
  }
  return [...frameworks].sort();
}

export function collectTestPaths(files: readonly string[]): string[] {
  const dirs = new Set<string>();
  for (const file of files) {
    if (!/\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(file)) continue;
    const dir = path.posix.dirname(file);
    dirs.add(dir === '' || dir === '.' ? '.' : dir);
  }
  for (const known of ['tests', 'test', '__tests__', 'e2e', 'cypress']) {
    if (files.some((file) => file.startsWith(`${known}/`))) dirs.add(known);
  }
  return [...dirs].sort().slice(0, 200);
}

export function collectAuthReferences(files: readonly string[], pkg: PackageJsonSummary): string[] {
  const references = new Set<string>();
  for (const dependency of AUTH_DEPENDENCIES) {
    if (hasDependency(pkg, dependency)) references.add(`dependency: ${dependency}`);
  }
  for (const file of files) {
    if (/(^|\/)(?:auth|middleware)\.(?:ts|tsx|js|jsx|mjs)$/i.test(file)) {
      references.add(file);
    } else if (
      file.startsWith('app/api/auth/') ||
      file.startsWith('src/auth/') ||
      file.startsWith('pages/api/auth/')
    ) {
      references.add(file);
    }
  }
  return [...references].sort().slice(0, 128);
}

export function collectDataReferences(files: readonly string[], pkg: PackageJsonSummary): string[] {
  const references = new Set<string>();
  for (const dependency of DATA_DEPENDENCIES) {
    if (hasDependency(pkg, dependency)) references.add(`dependency: ${dependency}`);
  }
  for (const file of files) {
    if (
      /(^|\/)schema\.prisma$/.test(file) ||
      /(^|\/)drizzle\.config\.(?:ts|js|mjs)$/.test(file) ||
      /(^|\/)migrations?\//.test(file) ||
      /(^|\/)knexfile\.(?:ts|js|cjs)$/.test(file)
    ) {
      references.add(file);
    }
  }
  return [...references].sort().slice(0, 128);
}
