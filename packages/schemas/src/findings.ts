import { z } from 'zod';
import { confidenceSchema, type Confidence } from './project.js';

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'informational'] as const;
export const FINDING_STATUSES = ['open', 'confirmed', 'false-positive', 'fixed', 'verified'] as const;
export const VERIFICATION_STATUSES = ['unverified', 'verified', 'failed'] as const;
export const PRIORITIES = ['P0', 'P1', 'P2', 'P3', 'P4'] as const;

export const severitySchema = z.enum(SEVERITIES);
export const findingStatusSchema = z.enum(FINDING_STATUSES);
export const verificationStatusSchema = z.enum(VERIFICATION_STATUSES);
export const prioritySchema = z.enum(PRIORITIES);

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  informational: 4,
};

const CONFIDENCE_OFFSET: Record<Confidence, number> = {
  confirmed: 0,
  high: 0,
  medium: 1,
  low: 2,
};

export function derivePriority(severity: Severity, confidence: Confidence): Priority {
  const index = Math.min(PRIORITIES.length - 1, SEVERITY_RANK[severity] + CONFIDENCE_OFFSET[confidence]);
  return PRIORITIES[index] ?? 'P4';
}

const httpUrlSchema = z.url().refine((value) => {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}, { message: 'must be an http(s) URL' });

export const findingSchema = z.strictObject({
  id: z.string().min(1).max(64),
  category: z.string().min(1).max(64),
  title: z.string().min(1).max(256),
  description: z.string().min(1).max(8000),
  severity: severitySchema,
  priority: prioritySchema.optional(),
  confidence: confidenceSchema,
  status: findingStatusSchema,
  url: httpUrlSchema.optional(),
  files: z.array(z.string().min(1).max(1024)).max(64),
  rootCause: z.string().min(1).max(8000).optional(),
  recommendation: z.string().min(1).max(8000),
  evidenceIds: z.array(z.string().min(1).max(64)).max(64),
  tool: z
    .strictObject({
      id: z.string().min(1).max(64),
      version: z.string().min(1).max(64).optional(),
    })
    .optional(),
  reproSteps: z.array(z.string().min(1).max(1024)).max(32),
  remediation: z.strictObject({
    available: z.boolean(),
    kind: z.enum(['code', 'config', 'manual']).optional(),
  }),
  verification: verificationStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime().optional(),
});

export type Severity = z.infer<typeof severitySchema>;
export type Priority = z.infer<typeof prioritySchema>;
export type FindingStatus = z.infer<typeof findingStatusSchema>;
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;
export type Finding = z.infer<typeof findingSchema>;
