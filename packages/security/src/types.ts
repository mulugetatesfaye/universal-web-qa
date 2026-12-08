import type { SecurityIntegration, SecurityPageResult } from '@uwqa/schemas';

export type SecurityMixedContentKind = 'active' | 'passive';

export interface SecurityMixedContent {
  tag: string;
  kind: SecurityMixedContentKind;
  url: string;
}

export interface SecurityFormObservation {
  action: string;
  method: string;
  hasPassword: boolean;
}

export interface SecurityDomProbe {
  metaCsp: boolean;
  mixedContent: SecurityMixedContent[];
  forms: SecurityFormObservation[];
}

export interface SecurityPageObservation {
  url: string;
  protocol: 'http:' | 'https:';
  headers: Readonly<Record<string, string>>;
  probe: SecurityDomProbe;
  probeError?: string;
}

export interface SecurityIntegrationInput {
  id: SecurityIntegration['id'];
  name: string;
  status: SecurityIntegration['status'];
  version?: string;
  error?: string;
}

export interface SecurityPageEvaluation {
  result: SecurityPageResult;
  findings: import('@uwqa/schemas').Finding[];
  hasIssues: boolean;
}
