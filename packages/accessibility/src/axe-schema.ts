import { z } from 'zod';

const selectorSchema = z.union([z.string(), z.array(z.string())]);

export const axeNodeSchema = z.object({
  target: z.array(selectorSchema),
  html: z.string().optional(),
  failureSummary: z.string().optional(),
  impact: z.string().nullable().optional(),
});

export const axeViolationSchema = z.object({
  id: z.string().min(1),
  impact: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  description: z.string().min(1),
  help: z.string().min(1),
  helpUrl: z.string().min(1),
  nodes: z.array(axeNodeSchema),
});

export const axeResultsSchema = z.object({
  violations: z.array(axeViolationSchema),
  incomplete: z.array(z.unknown()).optional(),
  testEngine: z
    .object({
      name: z.string().optional(),
      version: z.string().optional(),
    })
    .optional(),
  url: z.string().optional(),
});

export type AxeNode = z.infer<typeof axeNodeSchema>;
export type AxeViolation = z.infer<typeof axeViolationSchema>;
export type AxeResults = z.infer<typeof axeResultsSchema>;
