import { readFile } from 'node:fs/promises';
import { apiReportSchema, type ApiOperationResult, type ApiReport, type ApiSkipReason } from '@uwqa/schemas';
import {
  redactUrlCredentials,
  resolveWithin,
  toErrorMessage,
  toPosixRelative,
  truncateText,
} from '@uwqa/shared';
import { ApiSpecError, parseApiSpec, selectApiOperations } from './spec.js';
import type {
  ApiCheckOptions,
  ApiCheckRun,
  ApiFailure,
  ApiOperationPlan,
  ApiResponseContract,
} from './types.js';

const MAX_SPEC_BYTES = 2 * 1024 * 1024;
const MAX_CONTENT_TYPE_CHARS = 256;
const MAX_ERROR_CHARS = 1_000;
const MAX_URL_CHARS = 2_048;

function safeUrl(raw: string): string {
  return truncateText(redactUrlCredentials(raw), MAX_URL_CHARS);
}

function skipWarning(reason: ApiSkipReason, count: number): string {
  switch (reason) {
    case 'path-parameters':
      return `${count} API operation(s) with path parameters were skipped because no parameter values are configured.`;
    case 'required-parameters':
      return `${count} API operation(s) with required query, header, or cookie parameters were skipped.`;
    case 'authentication':
      return `${count} API operation(s) that require authentication were skipped; credentials are never sent.`;
    case 'unresolved-reference':
      return `${count} API operation(s) with unresolved parameter references were skipped.`;
    case 'no-responses':
      return `${count} API operation(s) without documented responses were skipped.`;
    case 'external-target':
      return `${count} API operation(s) resolved outside the configured origin and were skipped.`;
    case 'operation-limit':
      return `${count} API operation(s) exceeded the configured maxOperations limit and were skipped.`;
  }
}

function responseForStatus(
  responses: readonly ApiResponseContract[],
  status: number,
): ApiResponseContract | undefined {
  const exact = String(status);
  return (
    responses.find((response) => response.status === exact) ??
    responses.find((response) => response.status === `${Math.floor(status / 100)}XX`) ??
    responses.find((response) => response.status === 'default')
  );
}

function actualMediaType(contentType: string | undefined): string | undefined {
  if (contentType === undefined) return undefined;
  const [mediaType] = contentType.split(';');
  const normalized = mediaType?.trim().toLowerCase();
  return normalized === undefined || normalized.length === 0 ? undefined : normalized;
}

function mediaTypeMatches(actual: string, documented: string): boolean {
  const expected = documented.toLowerCase();
  if (expected === '*/*') return true;
  if (expected.endsWith('/*')) return actual.startsWith(expected.slice(0, -1));
  return actual === expected;
}

interface CheckedPlan {
  result: ApiOperationResult;
  failure?: ApiFailure;
}

async function checkPlan(
  plan: ApiOperationPlan,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<CheckedPlan> {
  const url = safeUrl(plan.url);
  let response: Response;
  try {
    response = await fetchImpl(plan.url, {
      method: plan.method,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const rawMessage = toErrorMessage(error);
    const sanitizedMessage = rawMessage.split(plan.url).join(url);
    const message = /abort|timeout/i.test(rawMessage)
      ? 'Request timed out or was aborted'
      : truncateText(sanitizedMessage, MAX_ERROR_CHARS);
    return {
      result: {
        method: plan.method,
        path: plan.path,
        url,
        outcome: 'failed',
        expectedStatuses: [...plan.expectedStatuses],
        error: message,
      },
      failure: {
        method: plan.method,
        path: plan.path,
        url,
        kind: 'request',
        expectedStatuses: [...plan.expectedStatuses],
        expectedMediaTypes: [],
        error: message,
      },
    };
  }

  void response.body?.cancel().catch(() => undefined);
  const httpStatus = response.status;
  const contentType = truncateText(response.headers.get('content-type') ?? '', MAX_CONTENT_TYPE_CHARS) || undefined;
  const contract = responseForStatus(plan.responses, httpStatus);

  if (contract === undefined) {
    return {
      result: {
        method: plan.method,
        path: plan.path,
        url,
        outcome: 'failed',
        httpStatus,
        expectedStatuses: [...plan.expectedStatuses],
        ...(contentType === undefined ? {} : { contentType }),
      },
      failure: {
        method: plan.method,
        path: plan.path,
        url,
        kind: 'status',
        expectedStatuses: [...plan.expectedStatuses],
        expectedMediaTypes: [],
        httpStatus,
        ...(contentType === undefined ? {} : { contentType }),
      },
    };
  }

  const actualType = actualMediaType(contentType);
  if (
    actualType !== undefined &&
    contract.mediaTypes.length > 0 &&
    !contract.mediaTypes.some((mediaType) => mediaTypeMatches(actualType, mediaType))
  ) {
    return {
      result: {
        method: plan.method,
        path: plan.path,
        url,
        outcome: 'failed',
        httpStatus,
        expectedStatuses: [...plan.expectedStatuses],
        ...(contentType === undefined ? {} : { contentType }),
      },
      failure: {
        method: plan.method,
        path: plan.path,
        url,
        kind: 'content-type',
        expectedStatuses: [...plan.expectedStatuses],
        expectedMediaTypes: [...contract.mediaTypes],
        httpStatus,
        ...(contentType === undefined ? {} : { contentType }),
      },
    };
  }

  return {
    result: {
      method: plan.method,
      path: plan.path,
      url,
      outcome: 'passed',
      httpStatus,
      expectedStatuses: [...plan.expectedStatuses],
      ...(contentType === undefined ? {} : { contentType }),
    },
  };
}

function unavailableReport(
  specPath: string,
  baseUrl: string,
  reason: string,
  warnings: string[],
): ApiCheckRun {
  return {
    report: apiReportSchema.parse({
      status: 'unavailable',
      specPath,
      baseUrl: safeUrl(baseUrl),
      operationsInSpec: 0,
      getHeadOperations: 0,
      checked: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      skipReasons: [],
      operations: [],
      unavailableReason: truncateText(reason, MAX_ERROR_CHARS),
    }),
    failures: [],
    warnings,
  };
}

export async function runApiContractChecks(options: ApiCheckOptions): Promise<ApiCheckRun> {
  const displaySpecPath = truncateText(options.specPath, 1_024);
  const warnings: string[] = [];
  let specFile: string;
  try {
    specFile = resolveWithin(options.projectRoot, options.specPath);
  } catch {
    return unavailableReport(
      displaySpecPath,
      options.baseUrl,
      'API spec path must stay inside the project root',
      ['API checks unavailable: the configured spec path escapes the project root.'],
    );
  }

  const relativeSpecPath = toPosixRelative(options.projectRoot, specFile);
  let contents: string;
  try {
    const bytes = await readFile(specFile);
    if (bytes.byteLength > MAX_SPEC_BYTES) {
      return unavailableReport(
        relativeSpecPath,
        options.baseUrl,
        `API spec exceeds the ${MAX_SPEC_BYTES} byte limit`,
        ['API checks unavailable: the spec file is too large.'],
      );
    }
    contents = bytes.toString('utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason = code === 'ENOENT' ? 'API spec file was not found' : 'API spec file could not be read';
    return unavailableReport(relativeSpecPath, options.baseUrl, reason, [`API checks unavailable: ${reason}.`]);
  }

  let parsed;
  try {
    parsed = parseApiSpec(contents);
  } catch (error) {
    const reason = error instanceof ApiSpecError ? error.message : 'API spec could not be parsed';
    return unavailableReport(relativeSpecPath, options.baseUrl, reason, [`API checks unavailable: ${reason}`]);
  }

  const selection = selectApiOperations(parsed, {
    baseUrl: options.baseUrl,
    maxOperations: options.maxOperations,
  });

  if (selection.otherMethods > 0) {
    warnings.push(
      `${selection.otherMethods} API operation(s) use methods other than GET or HEAD and were not exercised.`,
    );
  }
  for (const skipped of selection.skipped) warnings.push(skipWarning(skipped.reason, skipped.count));
  if (selection.plans.length === 0) {
    warnings.push(
      'No GET or HEAD API operations without path parameters, required parameters, or authentication could be checked; API coverage is zero.',
    );
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const operations: ApiOperationResult[] = [];
  const failures: ApiFailure[] = [];
  for (const plan of selection.plans) {
    const checked = await checkPlan(plan, options.timeoutMs, fetchImpl);
    operations.push(checked.result);
    if (checked.failure !== undefined) failures.push(checked.failure);
  }

  const passed = operations.filter((operation) => operation.outcome === 'passed').length;
  const failed = operations.length - passed;
  const skipped = selection.skipped.reduce((total, entry) => total + entry.count, 0);
  const status: ApiReport['status'] =
    operations.length === 0 || failed > 0 ? 'partial' : 'completed';

  const report = apiReportSchema.parse({
    status,
    specPath: relativeSpecPath,
    specVersion: parsed.version,
    baseUrl: safeUrl(options.baseUrl),
    operationsInSpec: selection.operationsInSpec,
    getHeadOperations: selection.getHeadOperations,
    checked: operations.length,
    passed,
    failed,
    skipped,
    skipReasons: selection.skipped,
    operations,
  });

  return { report, failures, warnings };
}
