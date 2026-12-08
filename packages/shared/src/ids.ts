import { randomBytes } from 'node:crypto';

export function createRunId(now: number = Date.now()): string {
  return `run_${now.toString(36)}_${randomBytes(4).toString('hex')}`;
}

export function createFindingId(): string {
  return `fnd_${randomBytes(6).toString('hex')}`;
}

export function createEvidenceId(): string {
  return `evd_${randomBytes(6).toString('hex')}`;
}
