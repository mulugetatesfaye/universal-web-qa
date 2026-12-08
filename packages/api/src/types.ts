import type {
  ApiOperationResult,
  ApiReport,
  ApiSkipReason,
  Finding,
} from '@uwqa/schemas';

export type ApiHttpMethod = 'GET' | 'HEAD';

export type ApiSpecVersion = 'openapi-3' | 'swagger-2';

export interface ApiResponseContract {
  status: string;
  mediaTypes: string[];
}

export interface ApiOperationPlan {
  method: ApiHttpMethod;
  path: string;
  url: string;
  responses: ApiResponseContract[];
  expectedStatuses: string[];
}

export interface ApiSkipCount {
  reason: ApiSkipReason;
  count: number;
}

export interface ApiOperationSelection {
  operationsInSpec: number;
  getHeadOperations: number;
  plans: ApiOperationPlan[];
  skipped: ApiSkipCount[];
  otherMethods: number;
}

export interface ApiFailure {
  method: ApiHttpMethod;
  path: string;
  url: string;
  kind: 'status' | 'content-type' | 'request';
  expectedStatuses: string[];
  expectedMediaTypes: string[];
  httpStatus?: number;
  contentType?: string;
  error?: string;
}

export interface ApiCheckRun {
  report: ApiReport;
  failures: ApiFailure[];
  warnings: string[];
}

export interface ApiCheckOptions {
  projectRoot: string;
  specPath: string;
  baseUrl: string;
  maxOperations: number;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

export interface ApiFindingOptions {
  evidenceIds: readonly string[];
  now?: () => Date;
}

export type ApiOperationReport = ApiOperationResult;

export type ApiFinding = Finding;
