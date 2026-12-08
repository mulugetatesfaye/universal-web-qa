import type { ToolCategory } from '@uwqa/schemas';

export interface ModuleProbeResult {
  found: boolean;
  version?: string;
  path?: string;
}

export interface CommandProbeResult {
  found: boolean;
  version?: string;
  exitCode?: number;
  error?: string;
}

export interface ToolProbeContext {
  probeModule(moduleName: string): Promise<ModuleProbeResult>;
  probeCommand(command: string, args: readonly string[], timeoutMs: number): Promise<CommandProbeResult>;
}

export type PlatformMap = Partial<Record<'win32' | 'linux' | 'darwin' | 'other', string>>;

export interface ToolDescriptor {
  id: string;
  name: string;
  category: ToolCategory;
  license?: string;
  platforms: string[];
  capabilities: string[];
  modules?: string[];
  command?: {
    args: string[];
    commands: PlatformMap;
  };
}
