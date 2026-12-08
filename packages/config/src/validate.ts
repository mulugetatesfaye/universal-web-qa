import { configSchema, type UwqaConfig } from '@uwqa/schemas';
import { ConfigError } from '@uwqa/shared';
import type { ZodError } from 'zod';

export function formatConfigIssues(error: ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.map(String).join('.');
    return path === '' ? issue.message : `${path}: ${issue.message}`;
  });
}

export function validateConfig(raw: unknown, source?: string): UwqaConfig {
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    const issues = formatConfigIssues(result.error);
    const label = source === undefined ? '' : ` in ${source}`;
    throw new ConfigError(
      `Invalid configuration${label}:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`,
      { details: { issues } },
    );
  }
  return result.data;
}
