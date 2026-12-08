import { createRequire } from 'node:module';
import path from 'node:path';
import {
  TOOL_DESCRIPTORS,
  createSystemProbeContext,
  detectTools,
  type ToolProbeContext,
} from '@uwqa/providers';
import type { SecurityIntegrationInput } from '@uwqa/security';
import type { CliDependencies } from './types.js';

const BUNDLED_PACKAGES = ['@uwqa/browser', '@uwqa/accessibility'] as const;
const SECURITY_TOOL_IDS = ['semgrep', 'zap', 'trivy'] as const;

export function createDefaultProbeContext(deps: CliDependencies): ToolProbeContext {
  const resolveFrom: string[] = [path.join(deps.cwd, 'package.json')];
  const require = createRequire(import.meta.url);
  for (const packageName of BUNDLED_PACKAGES) {
    try {
      resolveFrom.push(require.resolve(packageName));
    } catch {
      // The package is unavailable in this build; the project root is still probed.
    }
  }
  return createSystemProbeContext({ resolveFrom, env: deps.env });
}

export async function detectSecurityIntegrations(
  deps: CliDependencies,
): Promise<SecurityIntegrationInput[]> {
  const descriptors = TOOL_DESCRIPTORS.filter((descriptor) =>
    SECURITY_TOOL_IDS.includes(descriptor.id as (typeof SECURITY_TOOL_IDS)[number]),
  );
  const statuses = await detectTools(descriptors, deps.probes ?? createDefaultProbeContext(deps), {
    timeoutMs: 3_000,
    only: [...SECURITY_TOOL_IDS],
  });
  return statuses.map((status) => ({
    id: status.id as SecurityIntegrationInput['id'],
    name: status.name,
    status: status.status,
    ...(status.version === undefined ? {} : { version: status.version }),
    ...(status.error === undefined ? {} : { error: status.error }),
  }));
}
