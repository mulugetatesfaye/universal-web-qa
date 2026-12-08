import { describe, expect, it } from 'vitest';
import {
  createSecurityReport,
  evaluateSecurityPage,
  toSecurityIntegrations,
  type SecurityPageObservation,
} from '@uwqa/security';

const FIXED_NOW = () => new Date('2026-01-01T00:00:00.000Z');

function observation(overrides: Partial<SecurityPageObservation> = {}): SecurityPageObservation {
  return {
    url: 'https://site.test/',
    protocol: 'https:',
    headers: {},
    probe: { metaCsp: false, mixedContent: [], forms: [] },
    ...overrides,
  };
}

const GOOD_HEADERS = {
  'content-security-policy': "default-src 'self'; frame-ancestors 'self'",
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=()',
};

describe('passive security evaluation', () => {
  it('reports every missing header on a bare HTTPS page with deterministic finding ids', () => {
    const first = evaluateSecurityPage(observation(), { now: FIXED_NOW });
    const second = evaluateSecurityPage(observation(), { now: FIXED_NOW });

    expect(first.hasIssues).toBe(true);
    expect(first.result.headers).toEqual({
      contentSecurityPolicy: 'missing',
      strictTransportSecurity: 'missing',
      xContentTypeOptions: 'missing',
      frameProtection: 'missing',
      referrerPolicy: 'missing',
      permissionsPolicy: 'missing',
    });
    expect(first.findings.map((finding) => finding.title)).toEqual([
      'Missing Content-Security-Policy',
      'Missing Strict-Transport-Security',
      'Missing clickjacking protection',
      'Missing X-Content-Type-Options: nosniff',
      'Missing Referrer-Policy',
      'Missing Permissions-Policy',
    ]);
    expect(first.findings.every((finding) => finding.id.startsWith('fnd_sec_'))).toBe(true);
    expect(first.findings.every((finding) => finding.category === 'security')).toBe(true);
    expect(first.findings.map((finding) => finding.id)).toEqual(second.findings.map((finding) => finding.id));
    expect(first.result.mixedContent).toEqual([]);
    expect(first.result.insecureForms).toEqual([]);
  });

  it('treats a meta CSP as present and suppresses the CSP finding', () => {
    const result = evaluateSecurityPage(
      observation({ probe: { metaCsp: true, mixedContent: [], forms: [] } }),
      { now: FIXED_NOW },
    );

    expect(result.result.headers.contentSecurityPolicy).toBe('meta');
    expect(result.findings.map((finding) => finding.title)).not.toContain('Missing Content-Security-Policy');
  });

  it('records no findings when every header and the DOM are clean', () => {
    const result = evaluateSecurityPage(
      observation({ headers: GOOD_HEADERS }),
      { now: FIXED_NOW },
    );

    expect(result.hasIssues).toBe(false);
    expect(result.findings).toEqual([]);
    expect(result.result.headers).toEqual({
      contentSecurityPolicy: 'header',
      strictTransportSecurity: 'present',
      xContentTypeOptions: 'present',
      frameProtection: 'present',
      referrerPolicy: 'present',
      permissionsPolicy: 'present',
    });
  });

  it('reports active mixed content and password forms at high severity with evidence', () => {
    const result = evaluateSecurityPage(
      observation({
        headers: GOOD_HEADERS,
        probe: {
          metaCsp: false,
          mixedContent: [
            { tag: 'script', kind: 'active', url: 'http://cdn.test/app.js' },
            { tag: 'img', kind: 'passive', url: 'http://cdn.test/logo.png' },
          ],
          forms: [
            { action: 'http://site.test/login', method: 'post', hasPassword: true },
            { action: 'https://site.test/contact', method: 'post', hasPassword: false },
          ],
        },
      }),
      { evidenceIds: ['evd_1'], now: FIXED_NOW },
    );

    expect(result.result.mixedContent).toHaveLength(2);
    expect(result.result.insecureForms).toEqual([
      { action: 'http://site.test/login', method: 'POST', hasPassword: true },
    ]);
    expect(result.result.evidenceId).toBe('evd_1');
    expect(result.findings).toHaveLength(2);
    expect(result.findings.every((finding) => finding.severity === 'high')).toBe(true);
    expect(result.findings.every((finding) => finding.evidenceIds.includes('evd_1'))).toBe(true);
    expect(result.findings.map((finding) => finding.title)).toEqual([
      'HTTP resources loaded by an HTTPS page',
      'Password form submits over plaintext HTTP',
    ]);
  });

  it('ignores mixed content on HTTP pages but still flags plaintext password forms', () => {
    const result = evaluateSecurityPage(
      observation({
        url: 'http://site.test/',
        protocol: 'http:',
        probe: {
          metaCsp: false,
          mixedContent: [{ tag: 'script', kind: 'active', url: 'http://cdn.test/app.js' }],
          forms: [{ action: 'http://site.test/login', method: 'post', hasPassword: true }],
        },
      }),
      { now: FIXED_NOW },
    );

    expect(result.result.headers.strictTransportSecurity).toBe('not-applicable');
    expect(result.result.mixedContent).toEqual([]);
    expect(result.findings.map((finding) => finding.title)).not.toContain(
      'HTTP resources loaded by an HTTPS page',
    );
    expect(result.findings.map((finding) => finding.title)).not.toContain(
      'Missing Strict-Transport-Security',
    );
    expect(result.findings.map((finding) => finding.title)).toContain(
      'Password form submits over plaintext HTTP',
    );
  });

  it('marks CSP unknown and surfaces the probe error when the DOM probe fails', () => {
    const result = evaluateSecurityPage(
      observation({ probeError: 'Execution context was destroyed' }),
      { now: FIXED_NOW },
    );

    expect(result.result.headers.contentSecurityPolicy).toBe('unknown');
    expect(result.result.error).toContain('Execution context was destroyed');
    expect(result.findings.map((finding) => finding.title)).not.toContain(
      'Missing Content-Security-Policy',
    );
  });
});

describe('security integrations and report assembly', () => {
  it('maps detection-only tool inputs and never marks non-available tools available', () => {
    const integrations = toSecurityIntegrations([
      { id: 'semgrep', name: 'Semgrep', status: 'available', version: '1.2.3' },
      { id: 'zap', name: 'ZAP', status: 'missing' },
      { id: 'trivy', name: 'Trivy', status: 'error', error: 'probe failed' },
    ]);

    expect(integrations).toEqual([
      {
        id: 'semgrep',
        name: 'Semgrep',
        mode: 'detection-only',
        status: 'available',
        available: true,
        version: '1.2.3',
      },
      { id: 'zap', name: 'ZAP', mode: 'detection-only', status: 'missing', available: false },
      {
        id: 'trivy',
        name: 'Trivy',
        mode: 'detection-only',
        status: 'error',
        available: false,
        error: 'probe failed',
      },
    ]);
  });

  it('counts pages with issues and marks partial runs when a page errored', () => {
    const clean = evaluateSecurityPage(
      observation({ headers: GOOD_HEADERS }),
      { now: FIXED_NOW },
    ).result;
    const failed = evaluateSecurityPage(
      observation({ url: 'https://site.test/broken', probeError: 'probe failed' }),
      { now: FIXED_NOW },
    ).result;

    const report = createSecurityReport({
      pages: [clean, failed],
      integrations: [{ id: 'zap', name: 'ZAP', status: 'missing' }],
      truncated: true,
    });

    expect(report).toMatchObject({
      status: 'partial',
      scanMode: 'passive',
      activeScanning: 'not-run',
      checked: 2,
      pagesWithIssues: 1,
      truncated: true,
    });
    expect(report.integrations).toHaveLength(1);
  });
});
