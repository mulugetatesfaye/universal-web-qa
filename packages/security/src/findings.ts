import { createHash } from 'node:crypto';
import {
  derivePriority,
  findingSchema,
  securityPageResultSchema,
  type Finding,
  type SecurityPageHeaders,
  type SecurityIntegration,
  type Severity,
} from '@uwqa/schemas';
import { redactUrlCredentials, truncateText } from '@uwqa/shared';
import type {
  SecurityFormObservation,
  SecurityIntegrationInput,
  SecurityMixedContent,
  SecurityPageEvaluation,
  SecurityPageObservation,
} from './types.js';

const MAX_DESCRIPTION_CHARS = 8_000;
const MAX_RECOMMENDATION_CHARS = 8_000;
const MAX_REPRO_STEP_CHARS = 1_024;
const MAX_EVIDENCE_ITEMS = 10;

export interface SecurityFindingOptions {
  evidenceIds?: readonly string[];
  now?: () => Date;
}

interface HeaderIssue {
  check: string;
  title: string;
  severity: Severity;
  description: string;
  recommendation: string;
}

function stableFindingId(pageUrl: string, check: string): string {
  const digest = createHash('sha256').update(`${pageUrl}\n${check}`).digest('hex').slice(0, 16);
  return `fnd_sec_${digest}`;
}

function normalizeHeaders(headers: Readonly<Record<string, string>>): Map<string, string> {
  const normalized = new Map<string, string>();
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string') continue;
    normalized.set(name.trim().toLowerCase(), value.trim());
  }
  return normalized;
}

function headerValue(headers: Map<string, string>, name: string): string | undefined {
  const value = headers.get(name);
  return value === undefined || value.length === 0 ? undefined : value;
}

function hasFrameAncestors(csp: string | undefined): boolean {
  return csp !== undefined && /(?:^|;)\s*frame-ancestors\b/i.test(csp);
}

function headerState(present: boolean): 'present' | 'missing' {
  return present ? 'present' : 'missing';
}

function headerIssues(protocol: 'http:' | 'https:', headers: Map<string, string>, cspMissing: boolean): HeaderIssue[] {
  const issues: HeaderIssue[] = [];
  const csp = headerValue(headers, 'content-security-policy');
  const xfo = headerValue(headers, 'x-frame-options');
  const xcto = headerValue(headers, 'x-content-type-options');

  if (cspMissing) {
    issues.push({
      check: 'content-security-policy',
      title: 'Missing Content-Security-Policy',
      severity: 'medium',
      description:
        'No enforced Content-Security-Policy header or meta tag was found. CSP reduces the impact of script injection by restricting resource origins and inline execution.',
      recommendation:
        "Add a Content-Security-Policy header (for example, default-src 'self') that matches the application's resource needs, test it in report-only mode first, and avoid relying on meta tags alone.",
    });
  }

  if (protocol === 'https:' && headerValue(headers, 'strict-transport-security') === undefined) {
    issues.push({
      check: 'strict-transport-security',
      title: 'Missing Strict-Transport-Security',
      severity: 'medium',
      description:
        'No Strict-Transport-Security (HSTS) header was found on an HTTPS response. Without HSTS, browsers may still attempt plaintext HTTP connections.',
      recommendation:
        'Serve the site over HTTPS only and add a Strict-Transport-Security header after confirming every subdomain supports HTTPS. Start with a short max-age and increase it deliberately.',
    });
  }

  if (!hasFrameAncestors(csp) && xfo === undefined) {
    issues.push({
      check: 'frame-protection',
      title: 'Missing clickjacking protection',
      severity: 'medium',
      description:
        'Neither an X-Frame-Options header nor a CSP frame-ancestors directive was found. The page may be embeddable by another site.',
      recommendation:
        "Send Content-Security-Policy: frame-ancestors 'self' (or the exact allowed origins), and keep X-Frame-Options as a fallback for older browsers.",
    });
  }

  if (xcto === undefined || !xcto.toLowerCase().includes('nosniff')) {
    issues.push({
      check: 'x-content-type-options',
      title: 'Missing X-Content-Type-Options: nosniff',
      severity: 'low',
      description:
        'The response does not send X-Content-Type-Options: nosniff, so some browsers may MIME-sniff responses in unsafe ways.',
      recommendation: 'Send X-Content-Type-Options: nosniff on all responses.',
    });
  }

  if (headerValue(headers, 'referrer-policy') === undefined) {
    issues.push({
      check: 'referrer-policy',
      title: 'Missing Referrer-Policy',
      severity: 'low',
      description:
        'No Referrer-Policy header was found. Cross-origin requests may disclose more URL information than intended.',
      recommendation:
        'Send a Referrer-Policy such as strict-origin-when-cross-origin (or no-referrer where appropriate) for browser and API responses.',
    });
  }

  if (headerValue(headers, 'permissions-policy') === undefined) {
    issues.push({
      check: 'permissions-policy',
      title: 'Missing Permissions-Policy',
      severity: 'informational',
      description:
        'No Permissions-Policy header was found. The page does not explicitly restrict powerful browser features for itself or embedded content.',
      recommendation:
        'Send a Permissions-Policy that disables unused features (for example, camera=(), microphone=(), geolocation=()).',
    });
  }

  return issues;
}

function sanitizeUrl(raw: string): string {
  return truncateText(redactUrlCredentials(raw), 2_048);
}

function insecureForms(
  forms: readonly SecurityFormObservation[],
  protocol: 'http:' | 'https:',
): SecurityFormObservation[] {
  const flagged: SecurityFormObservation[] = [];
  for (const form of forms) {
    if (flagged.length >= MAX_EVIDENCE_ITEMS) break;
    let actionProtocol: string;
    try {
      actionProtocol = new URL(form.action).protocol;
    } catch {
      continue;
    }
    if (actionProtocol !== 'http:') continue;
    const isDowngrade = protocol === 'https:';
    if (!form.hasPassword && !isDowngrade) continue;
    flagged.push({
      action: sanitizeUrl(form.action),
      method: truncateText(form.method.toUpperCase(), 16),
      hasPassword: form.hasPassword,
    });
  }
  return flagged;
}

function mixedContentForPage(
  observation: SecurityPageObservation,
): SecurityMixedContent[] {
  if (observation.protocol !== 'https:') return [];
  return observation.probe.mixedContent.slice(0, MAX_EVIDENCE_ITEMS).map((entry) => ({
    tag: truncateText(entry.tag, 32),
    kind: entry.kind,
    url: sanitizeUrl(entry.url),
  }));
}

function headerReport(
  protocol: 'http:' | 'https:',
  headers: Map<string, string>,
  observation: SecurityPageObservation,
): SecurityPageHeaders {
  const csp = headerValue(headers, 'content-security-policy');
  const metaCsp = observation.probe.metaCsp;
  return {
    contentSecurityPolicy:
      csp !== undefined ? 'header' : metaCsp ? 'meta' : observation.probeError === undefined ? 'missing' : 'unknown',
    strictTransportSecurity:
      protocol === 'https:' ? headerState(headerValue(headers, 'strict-transport-security') !== undefined) : 'not-applicable',
    xContentTypeOptions: headerState(
      headerValue(headers, 'x-content-type-options')?.toLowerCase().includes('nosniff') === true,
    ),
    frameProtection: headerState(
      headerValue(headers, 'x-frame-options') !== undefined || hasFrameAncestors(csp),
    ),
    referrerPolicy: headerState(headerValue(headers, 'referrer-policy') !== undefined),
    permissionsPolicy: headerState(headerValue(headers, 'permissions-policy') !== undefined),
  };
}

function buildFinding(
  pageUrl: string,
  check: string,
  severity: Severity,
  title: string,
  description: string,
  recommendation: string,
  evidenceIds: readonly string[],
  createdAt: string,
  reproSteps: string[],
): Finding {
  return findingSchema.parse({
    id: stableFindingId(pageUrl, check),
    category: 'security',
    title: truncateText(title, 256),
    description: truncateText(description, MAX_DESCRIPTION_CHARS),
    severity,
    priority: derivePriority(severity, 'high'),
    confidence: 'high',
    status: 'open',
    url: pageUrl,
    files: [],
    recommendation: truncateText(recommendation, MAX_RECOMMENDATION_CHARS),
    evidenceIds: [...evidenceIds],
    tool: { id: 'uwqa-security' },
    reproSteps: reproSteps.map((step) => truncateText(step, MAX_REPRO_STEP_CHARS)),
    remediation: { available: false },
    verification: 'unverified',
    createdAt,
  });
}

export function evaluateSecurityPage(
  observation: SecurityPageObservation,
  options: SecurityFindingOptions = {},
): SecurityPageEvaluation {
  const now = options.now ?? (() => new Date());
  const createdAt = now().toISOString();
  const pageUrl = sanitizeUrl(observation.url);
  const headers = normalizeHeaders(observation.headers);
  const evidenceIds = options.evidenceIds === undefined ? [] : [...options.evidenceIds];
  const findings: Finding[] = [];

  const cspMissing =
    headerValue(headers, 'content-security-policy') === undefined &&
    !observation.probe.metaCsp &&
    observation.probeError === undefined;
  const issues = headerIssues(observation.protocol, headers, cspMissing);
  for (const issue of issues) {
    findings.push(
      buildFinding(
        pageUrl,
        issue.check,
        issue.severity,
        issue.title,
        issue.description,
        issue.recommendation,
        evidenceIds,
        createdAt,
        [
          `Open ${pageUrl}.`,
          'Inspect the response headers in browser developer tools or with curl -I.',
          `Confirm the ${issue.check} protection is missing or ineffective.`,
        ],
      ),
    );
  }

  const mixedContent = mixedContentForPage(observation);
  if (mixedContent.length > 0) {
    const active = mixedContent.some((entry) => entry.kind === 'active');
    const samples = mixedContent
      .slice(0, 5)
      .map((entry) => `${entry.tag} (${entry.kind}) ${entry.url}`)
      .join('; ');
    const extra = mixedContent.length > 5 ? ` (+${mixedContent.length - 5} more)` : '';
    findings.push(
      buildFinding(
        pageUrl,
        'mixed-content',
        active ? 'high' : 'medium',
        'HTTP resources loaded by an HTTPS page',
        `The HTTPS page loads ${mixedContent.length} HTTP resource(s), which browsers may block or warn about: ${samples}${extra}. Active mixed content is blocked outright by modern browsers.`,
        'Serve every script, stylesheet, image, frame, and media resource over HTTPS. Update hard-coded http:// URLs, CDN references, and protocol-relative links.',
        evidenceIds,
        createdAt,
        [
          `Open ${pageUrl} over HTTPS.`,
          'Inspect the Network panel for requests whose scheme is http:.',
          'Change those resource URLs to https:// and verify every resource still loads.',
        ],
      ),
    );
  }

  const forms = insecureForms(observation.probe.forms, observation.protocol);
  if (forms.length > 0) {
    const password = forms.some((form) => form.hasPassword);
    const samples = forms
      .slice(0, 5)
      .map((form) => `${form.method} ${form.action}${form.hasPassword ? ' (password field)' : ''}`)
      .join('; ');
    const extra = forms.length > 5 ? ` (+${forms.length - 5} more)` : '';
    findings.push(
      buildFinding(
        pageUrl,
        'insecure-form-action',
        password ? 'high' : 'medium',
        password ? 'Password form submits over plaintext HTTP' : 'Form action downgrades to plaintext HTTP',
        `The page contains ${forms.length} form(s) whose action uses HTTP: ${samples}${extra}. Submitted data, including credentials when present, can be read or modified in transit.`,
        'Submit forms only to HTTPS endpoints. Enforce HTTPS at the edge, update action URLs, and verify the final post-submit URL is HTTPS.',
        evidenceIds,
        createdAt,
        [
          `Open ${pageUrl}.`,
          'Inspect each form action URL and submit method.',
          'Submit to an HTTPS endpoint and confirm the request cannot be downgraded.',
        ],
      ),
    );
  }

  const result = securityPageResultSchema.parse({
    url: pageUrl,
    headers: headerReport(observation.protocol, headers, observation),
    mixedContent,
    insecureForms: forms,
    ...(evidenceIds.length === 0 ? {} : { evidenceId: evidenceIds[0] }),
    ...(observation.probeError === undefined ? {} : { error: truncateText(observation.probeError, 1_000) }),
  });

  return { result, findings, hasIssues: findings.length > 0 };
}

export function toSecurityIntegrations(
  inputs: readonly SecurityIntegrationInput[],
): SecurityIntegration[] {
  return inputs.slice(0, 3).map((input) => {
    const status = input.status;
    return {
      id: input.id,
      name: truncateText(input.name, 128),
      mode: 'detection-only' as const,
      status,
      available: status === 'available',
      ...(input.version === undefined ? {} : { version: truncateText(input.version, 64) }),
      ...(input.error === undefined ? {} : { error: truncateText(input.error, 500) }),
    };
  });
}
