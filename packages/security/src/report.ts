import { securityReportSchema, type SecurityPageResult, type SecurityReport } from '@uwqa/schemas';
import { toSecurityIntegrations } from './findings.js';
import type { SecurityIntegrationInput } from './types.js';

export interface SecurityReportInput {
  pages: readonly SecurityPageResult[];
  integrations?: readonly SecurityIntegrationInput[];
  truncated: boolean;
}

function pageHasIssues(page: SecurityPageResult): boolean {
  const headers = page.headers;
  return (
    headers.contentSecurityPolicy === 'missing' ||
    headers.strictTransportSecurity === 'missing' ||
    headers.xContentTypeOptions === 'missing' ||
    headers.frameProtection === 'missing' ||
    headers.referrerPolicy === 'missing' ||
    headers.permissionsPolicy === 'missing' ||
    page.mixedContent.length > 0 ||
    page.insecureForms.length > 0
  );
}

export function createSecurityReport(input: SecurityReportInput): SecurityReport {
  return securityReportSchema.parse({
    status: input.pages.some((page) => page.error !== undefined) ? 'partial' : 'completed',
    scanMode: 'passive',
    activeScanning: 'not-run',
    checked: input.pages.length,
    pagesWithIssues: input.pages.filter(pageHasIssues).length,
    truncated: input.truncated,
    pages: [...input.pages],
    integrations: toSecurityIntegrations(input.integrations ?? []),
  });
}
