import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

function packageEntry(name: string): string {
  return fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));
}

export default defineConfig({
  resolve: {
    alias: {
      '@uwqa/shared': packageEntry('shared'),
      '@uwqa/schemas': packageEntry('schemas'),
      '@uwqa/config': packageEntry('config'),
      '@uwqa/providers': packageEntry('providers'),
      '@uwqa/project-detector': packageEntry('project-detector'),
      '@uwqa/core': packageEntry('core'),
      '@uwqa/browser': packageEntry('browser'),
      '@uwqa/crawler': packageEntry('crawler'),
      '@uwqa/accessibility': packageEntry('accessibility'),
      '@uwqa/api': packageEntry('api'),
      '@uwqa/security': packageEntry('security'),
      '@uwqa/evidence': packageEntry('evidence'),
      '@uwqa/findings': packageEntry('findings'),
      '@uwqa/reporting': packageEntry('reporting'),
      '@uwqa/compatibility': packageEntry('compatibility'),
      '@uwqa/performance': packageEntry('performance'),
      '@uwqa/responsive': packageEntry('responsive'),
      '@uwqa/visual': packageEntry('visual'),
      '@uwqa/runner': packageEntry('runner'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/*/tests/**/*.test.ts',
      'apps/*/tests/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
