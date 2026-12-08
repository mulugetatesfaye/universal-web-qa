import type { FrameworkDetection, FrameworkId } from '@uwqa/schemas';
import type { PackageJsonSummary } from './package-json.js';

export interface FrameworkInput {
  packageJson: PackageJsonSummary;
  files: readonly string[];
}

interface FrameworkRule {
  id: FrameworkId;
  dependencies: string[];
  configFiles: RegExp[];
}

const FRAMEWORK_RULES: readonly FrameworkRule[] = [
  { id: 'nextjs', dependencies: ['next'], configFiles: [/^next\.config\.(?:js|mjs|cjs|ts)$/] },
  { id: 'nuxt', dependencies: ['nuxt'], configFiles: [/^nuxt\.config\.(?:js|mjs|cjs|ts)$/] },
  { id: 'sveltekit', dependencies: ['@sveltejs/kit'], configFiles: [/^svelte\.config\.(?:js|mjs|cjs|ts)$/] },
  { id: 'angular', dependencies: ['@angular/core'], configFiles: [/^angular\.json$/] },
  { id: 'astro', dependencies: ['astro'], configFiles: [/^astro\.config\.(?:js|mjs|cjs|ts)$/] },
  { id: 'svelte', dependencies: ['svelte'], configFiles: [] },
  { id: 'vue', dependencies: ['vue'], configFiles: [] },
  { id: 'react', dependencies: ['react'], configFiles: [] },
  { id: 'vite', dependencies: ['vite'], configFiles: [/^vite\.config\.(?:js|mjs|cjs|ts)$/] },
];

export function detectFramework(input: FrameworkInput): FrameworkDetection {
  const rootFiles = new Set(input.files.filter((file) => !file.includes('/')));
  const hasDependency = (name: string): boolean =>
    Object.hasOwn(input.packageJson.dependencies, name) ||
    Object.hasOwn(input.packageJson.devDependencies, name);

  for (const rule of FRAMEWORK_RULES) {
    const dependency = rule.dependencies.find(hasDependency);
    const configFile = [...rootFiles].find((file) => rule.configFiles.some((pattern) => pattern.test(file)));
    if (dependency === undefined && configFile === undefined) continue;

    const evidence: string[] = [];
    if (dependency !== undefined) evidence.push(`package dependency: ${dependency}`);
    if (configFile !== undefined) evidence.push(`config file: ${configFile}`);
    return {
      id: rule.id,
      confidence: dependency !== undefined && configFile !== undefined ? 'confirmed' : 'high',
      evidence,
    };
  }

  if (rootFiles.has('wp-config.php')) {
    return { id: 'wordpress', confidence: 'high', evidence: ['file: wp-config.php'] };
  }
  if (input.files.some((file) => file.startsWith('wp-content/'))) {
    return { id: 'wordpress', confidence: 'medium', evidence: ['directory: wp-content/'] };
  }
  if (rootFiles.has('artisan') && rootFiles.has('composer.json')) {
    return { id: 'laravel', confidence: 'high', evidence: ['files: artisan, composer.json'] };
  }
  if (rootFiles.has('manage.py')) {
    return { id: 'django', confidence: 'medium', evidence: ['file: manage.py'] };
  }
  if (rootFiles.has('index.html')) {
    return { id: 'static-html', confidence: 'medium', evidence: ['file: index.html'] };
  }

  return { id: 'unknown', confidence: 'low', evidence: [] };
}
