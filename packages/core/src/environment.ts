import os from 'node:os';

export interface EnvironmentInfo {
  nodeVersion: string;
  platform: NodeJS.Platform;
  arch: string;
  cpuCount: number;
  totalMemoryMb: number;
  ci: boolean;
}

export function inspectEnvironment(env: NodeJS.ProcessEnv = process.env): EnvironmentInfo {
  return {
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    cpuCount: os.cpus().length,
    totalMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
    ci: env.CI === 'true' || env.CI === '1' || env.GITHUB_ACTIONS === 'true',
  };
}
