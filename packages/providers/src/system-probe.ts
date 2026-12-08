import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { truncateText } from '@uwqa/shared';
import { parseVersion } from './detect.js';
import type { ModuleProbeResult, ToolProbeContext } from './types.js';

const MAX_OUTPUT_BYTES = 64 * 1024;

// EINVAL covers Windows .bat/.cmd launchers, which cannot run without a shell.
// We never spawn a shell, so such tools are reported as unavailable rather than broken.
const COMMAND_UNAVAILABLE_CODES: ReadonlySet<string> = new Set(['ENOENT', 'EINVAL', 'ENOTDIR']);

export function isCommandUnavailableError(code: string | number | null | undefined): boolean {
  return typeof code === 'string' && COMMAND_UNAVAILABLE_CODES.has(code);
}

export interface SystemProbeOptions {
  resolveFrom?: string | readonly string[];
  env?: NodeJS.ProcessEnv;
}

export function createSystemProbeContext(options: SystemProbeOptions = {}): ToolProbeContext {
  const sources =
    options.resolveFrom === undefined
      ? [import.meta.url]
      : typeof options.resolveFrom === 'string'
        ? [options.resolveFrom]
        : [...options.resolveFrom];
  const requires = (sources.length === 0 ? [import.meta.url] : sources).map((source) => createRequire(source));
  const env = options.env ?? process.env;

  return {
    async probeModule(moduleName: string): Promise<ModuleProbeResult> {
      for (const require of requires) {
        let resolved: string;
        try {
          resolved = require.resolve(moduleName);
        } catch {
          continue;
        }
        return {
          found: true,
          path: resolved,
          version: await readModuleVersion(require, moduleName),
        };
      }
      return { found: false };
    },

    probeCommand(command, args, timeoutMs) {
      return new Promise((resolve) => {
        try {
          execFile(
            command,
            [...args],
            { timeout: timeoutMs, windowsHide: true, maxBuffer: MAX_OUTPUT_BYTES, env },
            (error, stdout, stderr) => {
              const version = parseVersion(`${stdout}\n${stderr}`);
              if (error === null) {
                resolve({ found: true, version, exitCode: 0 });
                return;
              }
              if (isCommandUnavailableError(error.code)) {
                resolve({ found: false });
                return;
              }
              if (version !== undefined) {
                resolve({
                  found: true,
                  version,
                  exitCode: typeof error.code === 'number' ? error.code : undefined,
                });
                return;
              }
              resolve({ found: false, error: truncateText(error.message, 400) });
            },
          );
        } catch (error) {
          // Some spawn failures (EINVAL on Windows .bat files) throw synchronously.
          const code = (error as NodeJS.ErrnoException).code;
          if (isCommandUnavailableError(code)) {
            resolve({ found: false });
            return;
          }
          resolve({
            found: false,
            error: truncateText(error instanceof Error ? error.message : String(error), 400),
          });
        }
      });
    },
  };
}

async function readModuleVersion(require: NodeRequire, moduleName: string): Promise<string | undefined> {
  try {
    const packageJsonPath = require.resolve(`${moduleName}/package.json`);
    const contents = await readFile(packageJsonPath, 'utf8');
    const parsed = JSON.parse(contents) as { version?: unknown };
    return typeof parsed.version === 'string' ? parsed.version : undefined;
  } catch {
    return undefined;
  }
}
