import { toolStatusSchema, type ToolStatus } from '@uwqa/schemas';
import { ExecutionError, truncateText } from '@uwqa/shared';
import type { CommandProbeResult, ModuleProbeResult, PlatformMap, ToolDescriptor, ToolProbeContext } from './types.js';

export interface DetectToolsOptions {
  timeoutMs?: number;
  only?: readonly string[];
  now?: () => Date;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_ERROR_CHARS = 400;

export function parseVersion(output: string): string | undefined {
  const match = /v?(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.]+)?)/.exec(output);
  return match?.[1];
}

export function resolvePlatformCommand(commands: PlatformMap, platform: NodeJS.Platform): string | undefined {
  const key = platform === 'win32' || platform === 'linux' || platform === 'darwin' ? platform : 'other';
  return commands[key] ?? commands.other;
}

export async function detectTool(
  descriptor: ToolDescriptor,
  context: ToolProbeContext,
  timeoutMs: number,
  checkedAt: Date,
): Promise<ToolStatus> {
  const errors: string[] = [];
  let moduleResult: ModuleProbeResult | undefined;
  let commandResult: CommandProbeResult | undefined;

  for (const moduleName of descriptor.modules ?? []) {
    try {
      const result = await context.probeModule(moduleName);
      if (result.found) {
        moduleResult = result;
        break;
      }
    } catch (error) {
      errors.push(truncateText(error instanceof Error ? error.message : String(error), MAX_ERROR_CHARS));
    }
  }

  const command = descriptor.command === undefined ? undefined : resolvePlatformCommand(descriptor.command.commands, process.platform);
  if (descriptor.command !== undefined && command !== undefined) {
    try {
      commandResult = await context.probeCommand(command, descriptor.command.args, timeoutMs);
      if (!commandResult.found && commandResult.error !== undefined) {
        errors.push(truncateText(commandResult.error, MAX_ERROR_CHARS));
      }
    } catch (error) {
      errors.push(truncateText(error instanceof Error ? error.message : String(error), MAX_ERROR_CHARS));
    }
  }

  const available = moduleResult !== undefined || commandResult?.found === true;
  const error = errors.length > 0 ? errors[0] : undefined;

  const candidate = {
    id: descriptor.id,
    name: descriptor.name,
    category: descriptor.category,
    status: available ? 'available' : error !== undefined ? 'error' : 'missing',
    available,
    ...(moduleResult?.version ?? commandResult?.version) === undefined
      ? {}
      : { version: moduleResult?.version ?? commandResult?.version },
    installMethod: moduleResult !== undefined ? 'dependency' : commandResult?.found === true ? 'binary' : 'unknown',
    capabilities: descriptor.capabilities,
    platforms: descriptor.platforms,
    ...(descriptor.license === undefined ? {} : { license: descriptor.license }),
    ...(error === undefined || available ? {} : { error }),
    checkedAt: checkedAt.toISOString(),
  };

  const parsed = toolStatusSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new ExecutionError(`Internal error: invalid tool status produced for "${descriptor.id}"`, {
      cause: parsed.error,
    });
  }
  return parsed.data;
}

export async function detectTools(
  descriptors: readonly ToolDescriptor[],
  context: ToolProbeContext,
  options: DetectToolsOptions = {},
): Promise<ToolStatus[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const now = options.now ?? (() => new Date());
  const only = options.only;
  const selected = only === undefined ? descriptors : descriptors.filter((descriptor) => only.includes(descriptor.id));

  const results: ToolStatus[] = [];
  for (const descriptor of selected) {
    results.push(await detectTool(descriptor, context, timeoutMs, now()));
  }
  return results;
}
