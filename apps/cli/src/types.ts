import type { ToolProbeContext } from '@uwqa/providers';

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

export interface CliDependencies {
  io: Io;
  cwd: string;
  env: NodeJS.ProcessEnv;
  probes: ToolProbeContext | undefined;
}

export interface RunCliOptions {
  io?: Io;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  probes?: ToolProbeContext;
}
