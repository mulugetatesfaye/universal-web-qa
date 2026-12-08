import type {
  ApiHttpMethod,
  ApiOperationPlan,
  ApiOperationSelection,
  ApiResponseContract,
  ApiSkipCount,
  ApiSpecVersion,
} from './types.js';

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;
const CHECKED_METHODS = new Set(['get', 'head']);
const VALID_STATUS_KEY = /^(?:[1-5]\d\d|[1-5]XX|default)$/i;
const MAX_MEDIA_TYPES = 8;
const MAX_STATUSES = 32;
const MAX_MEDIA_TYPE_CHARS = 256;

export class ApiSpecError extends Error {
  override readonly name = 'ApiSpecError';
}

export interface ParsedApiSpec {
  version: ApiSpecVersion;
  paths: Record<string, unknown>;
  security: unknown;
  produces: readonly string[];
}

type SkipReason = ApiSkipCount['reason'];

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function stringArray(value: unknown, maxItems: number, maxChars: number): string[] {
  return asArray(value)
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .slice(0, maxItems)
    .map((entry) => entry.trim().slice(0, maxChars));
}

export function parseApiSpec(contents: string): ParsedApiSpec {
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new ApiSpecError(
      `API spec is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const root = asRecord(parsed);
  if (root === undefined) throw new ApiSpecError('API spec must be a JSON object');

  const version: ApiSpecVersion =
    typeof root.openapi === 'string' && /^3(?:\.|$)/.test(root.openapi)
      ? 'openapi-3'
      : root.swagger === '2.0'
        ? 'swagger-2'
        : (() => {
            throw new ApiSpecError('Only OpenAPI 3.x and Swagger 2.0 documents are supported');
          })();

  const paths = asRecord(root.paths);
  if (paths === undefined) throw new ApiSpecError('API spec must contain a paths object');

  return {
    version,
    paths,
    security: root.security,
    produces: stringArray(root.produces, MAX_MEDIA_TYPES, MAX_MEDIA_TYPE_CHARS),
  };
}

function responseContracts(
  responses: Record<string, unknown>,
  version: ApiSpecVersion,
  produces: readonly string[],
): ApiResponseContract[] {
  const contracts: ApiResponseContract[] = [];
  for (const status of Object.keys(responses)) {
    if (!VALID_STATUS_KEY.test(status)) continue;
    const response = asRecord(responses[status]);
    const mediaTypes =
      version === 'openapi-3'
        ? stringArray(asRecord(response?.content) === undefined ? [] : Object.keys(asRecord(response?.content) ?? {}), MAX_MEDIA_TYPES, MAX_MEDIA_TYPE_CHARS)
        : [...produces];
    contracts.push({
      status: status === 'default' ? 'default' : status.toUpperCase(),
      mediaTypes,
    });
    if (contracts.length >= MAX_STATUSES) break;
  }
  return contracts.sort((left, right) => left.status.localeCompare(right.status));
}

function requiredParameterSkip(
  pathItemParameters: readonly unknown[],
  operationParameters: readonly unknown[],
): SkipReason | undefined {
  for (const raw of [...pathItemParameters, ...operationParameters]) {
    const parameter = asRecord(raw);
    if (parameter === undefined || '$ref' in parameter || typeof parameter.in !== 'string') {
      return 'unresolved-reference';
    }
    if (parameter.in === 'path') return 'path-parameters';
    if (parameter.in !== 'query' && parameter.in !== 'header' && parameter.in !== 'cookie') continue;
    if (parameter.required === true) return 'required-parameters';
  }
  return undefined;
}

function requiresAuthentication(security: unknown): boolean {
  if (security === undefined) return false;
  const requirements = asArray(security);
  if (requirements.length === 0) return false;
  return requirements.some((requirement) => {
    const record = asRecord(requirement);
    return record !== undefined && Object.keys(record).length > 0;
  });
}

function skipReasonFor(
  method: ApiHttpMethod,
  path: string,
  pathItemParameters: readonly unknown[],
  operation: Record<string, unknown>,
  globalSecurity: unknown,
  responses: Record<string, unknown>,
  baseUrl: string,
): SkipReason | undefined {
  if (!path.startsWith('/')) throw new ApiSpecError('OpenAPI paths must start with "/"');
  if (path.includes('{')) return 'path-parameters';

  const parameterReason = requiredParameterSkip(
    pathItemParameters,
    asArray(operation.parameters),
  );
  if (parameterReason !== undefined) return parameterReason;

  const security = 'security' in operation ? operation.security : globalSecurity;
  if (requiresAuthentication(security)) return 'authentication';

  if (responseContracts(responses, 'openapi-3', []).length === 0) return 'no-responses';

  let target: URL;
  try {
    target = new URL(path, baseUrl);
  } catch {
    return 'external-target';
  }
  const base = new URL(baseUrl);
  if (target.origin !== base.origin || (target.protocol !== 'http:' && target.protocol !== 'https:')) {
    return 'external-target';
  }
  void method;
  return undefined;
}

export function selectApiOperations(
  spec: ParsedApiSpec,
  options: { baseUrl: string; maxOperations: number },
): ApiOperationSelection {
  const plans: ApiOperationPlan[] = [];
  const skipCounts = new Map<SkipReason, number>();
  let operationsInSpec = 0;
  let getHeadOperations = 0;
  let otherMethods = 0;

  const addSkip = (reason: SkipReason): void => {
    skipCounts.set(reason, (skipCounts.get(reason) ?? 0) + 1);
  };

  for (const path of Object.keys(spec.paths).sort()) {
    const pathItem = asRecord(spec.paths[path]);
    if (pathItem === undefined) continue;
    const pathItemParameters = asArray(pathItem.parameters);

    for (const method of HTTP_METHODS) {
      const rawOperation = pathItem[method];
      if (rawOperation === undefined) continue;
      const operation = asRecord(rawOperation);
      if (operation === undefined) continue;
      operationsInSpec += 1;
      if (!CHECKED_METHODS.has(method)) {
        otherMethods += 1;
        continue;
      }

      getHeadOperations += 1;
      const httpMethod: ApiHttpMethod = method === 'head' ? 'HEAD' : 'GET';
      const rawResponses = asRecord(operation.responses);
      const responses = rawResponses ?? {};
      const reason = skipReasonFor(
        httpMethod,
        path,
        pathItemParameters,
        operation,
        spec.security,
        responses,
        options.baseUrl,
      );
      if (reason !== undefined) {
        addSkip(reason);
        continue;
      }

      if (plans.length >= options.maxOperations) {
        addSkip('operation-limit');
        continue;
      }

      const produces = stringArray(operation.produces, MAX_MEDIA_TYPES, MAX_MEDIA_TYPE_CHARS);
      const contracts = responseContracts(responses, spec.version, produces.length > 0 ? produces : spec.produces);
      if (contracts.length === 0) {
        addSkip('no-responses');
        continue;
      }

      plans.push({
        method: httpMethod,
        path,
        url: new URL(path, options.baseUrl).toString(),
        responses: contracts,
        expectedStatuses: contracts.map((contract) => contract.status),
      });
    }
  }

  const skipped: ApiSkipCount[] = [...skipCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((left, right) => left.reason.localeCompare(right.reason));

  return {
    operationsInSpec,
    getHeadOperations,
    plans,
    skipped,
    otherMethods,
  };
}
