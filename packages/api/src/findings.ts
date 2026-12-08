import { createHash } from 'node:crypto';
import { derivePriority, findingSchema, type Finding, type Severity } from '@uwqa/schemas';
import { truncateText } from '@uwqa/shared';
import type { ApiFailure, ApiFindingOptions } from './types.js';

const MAX_DESCRIPTION_CHARS = 8_000;
const MAX_RECOMMENDATION_CHARS = 8_000;
const MAX_REPRO_STEP_CHARS = 1_024;

function stableFindingId(failure: ApiFailure): string {
  const observed = `${failure.httpStatus ?? ''}\n${failure.contentType ?? ''}`;
  const digest = createHash('sha256')
    .update(`${failure.method}\n${failure.path}\n${failure.kind}\n${observed}`)
    .digest('hex')
    .slice(0, 16);
  return `fnd_api_${digest}`;
}

function severityFor(failure: ApiFailure): Severity {
  if (failure.kind === 'content-type') return 'low';
  if (failure.kind === 'request') return 'medium';
  const status = failure.httpStatus ?? 0;
  if (status >= 500) return 'high';
  if (status >= 400) return 'medium';
  if (status >= 300) return 'low';
  return 'medium';
}

function titleFor(failure: ApiFailure): string {
  if (failure.kind === 'request') return `API request failed: ${failure.method} ${failure.path}`;
  if (failure.kind === 'content-type') return `API content type mismatch: ${failure.method} ${failure.path}`;
  return `API status contract deviation: ${failure.method} ${failure.path} returned ${failure.httpStatus ?? 'no status'}`;
}

function expectedStatuses(failure: ApiFailure): string {
  return failure.expectedStatuses.length === 0 ? 'not documented' : failure.expectedStatuses.join(', ');
}

function descriptionFor(failure: ApiFailure): string {
  const target = `a non-destructive ${failure.method} request to ${failure.url}`;
  if (failure.kind === 'request') {
    return `Sending ${target} failed before a response was received: ${failure.error ?? 'unknown network error'}. The full API contract could not be checked for this operation.`;
  }
  if (failure.kind === 'content-type') {
    return `Sending ${target} returned HTTP ${failure.httpStatus ?? 'unknown'} with content type ${failure.contentType ?? 'not reported'}, which is not among the documented media types (${failure.expectedMediaTypes.join(', ') || 'none'}).`;
  }
  return `Sending ${target} returned HTTP ${failure.httpStatus ?? 'no status'}, but the API document lists ${expectedStatuses(failure)} for this operation. The response status is outside the documented contract.`;
}

function recommendationFor(failure: ApiFailure): string {
  if (failure.kind === 'request') {
    return 'Confirm the endpoint is deployed and reachable from the audit environment, then rerun the non-destructive check. If the endpoint intentionally requires parameters or authentication, document that and exclude it from unauthenticated checks.';
  }
  if (failure.kind === 'content-type') {
    return 'Return one of the documented content types for this response, or update the API document if the current media type is intentional. Verify with a non-destructive request.';
  }
  return 'Return a documented status code for this operation, or update the OpenAPI document if the current behavior is intentional. Verification must not use destructive requests.';
}

export function mapApiFailuresToFindings(
  failures: readonly ApiFailure[],
  options: ApiFindingOptions,
): Finding[] {
  const createdAt = (options.now ?? (() => new Date()))().toISOString();
  return failures.map((failure) => {
    const severity = severityFor(failure);
    const evidenceIds = [...options.evidenceIds];
    return findingSchema.parse({
      id: stableFindingId(failure),
      category: 'api',
      title: truncateText(titleFor(failure), 256),
      description: truncateText(descriptionFor(failure), MAX_DESCRIPTION_CHARS),
      severity,
      priority: derivePriority(severity, failure.kind === 'content-type' ? 'medium' : 'high'),
      confidence: failure.kind === 'content-type' ? 'medium' : 'high',
      status: 'open',
      url: failure.url,
      files: [],
      recommendation: truncateText(recommendationFor(failure), MAX_RECOMMENDATION_CHARS),
      evidenceIds,
      tool: { id: 'uwqa-api' },
      reproSteps: [
        truncateText(
          `Send a ${failure.method} request to ${failure.url} without credentials, a request body, or automatic redirects.`,
          MAX_REPRO_STEP_CHARS,
        ),
        truncateText(
          `Compare the response status and content type with the documented responses (${expectedStatuses(failure)}).`,
          MAX_REPRO_STEP_CHARS,
        ),
        'Do not use destructive requests, authentication bypasses, or exploit payloads.',
      ],
      remediation: { available: false },
      verification: 'unverified',
      createdAt,
    });
  });
}
