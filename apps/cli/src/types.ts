import type { AxeCoreBundle } from '@uwqa/accessibility';
import type { BrowserProvider } from '@uwqa/browser';
import type { LighthouseRunner } from '@uwqa/performance';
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
  browserProvider: BrowserProvider | undefined;
  axeBundle: AxeCoreBundle | undefined;
  lighthouseRunner: LighthouseRunner | undefined;
}

export interface RunCliOptions {
  io?: Io;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  probes?: ToolProbeContext;
  browserProvider?: BrowserProvider;
  axeBundle?: AxeCoreBundle;
  lighthouseRunner?: LighthouseRunner;
}
