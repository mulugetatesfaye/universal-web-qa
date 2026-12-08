import { Command, CommanderError } from 'commander';
import { UWQA_VERSION, UwqaError, toErrorMessage } from '@uwqa/shared';
import { runConfigCommand } from './commands/config.js';
import { runInitCommand } from './commands/init.js';
import { runInspectCommand } from './commands/inspect.js';
import { runScanCommand } from './commands/scan.js';
import { runToolsCommand } from './commands/tools.js';
import { ExitCode } from './exit-codes.js';
import { createStdIo } from './io.js';
import type { CliDependencies, Io, RunCliOptions } from './types.js';

export function buildProgram(deps: CliDependencies): Command {
  const program = new Command();

  program
    .name('uwqa')
    .description('Universal Web QA — evidence-based website quality engineering')
    .version(UWQA_VERSION);

  program
    .command('init')
    .description('create a uwqa.config.json in the project')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--yes', 'overwrite an existing configuration file')
    .option('--dry-run', 'print the configuration instead of writing it')
    .action(async (options: { project?: string; yes?: boolean; dryRun?: boolean }) => {
      await runInitCommand(deps, options);
    });

  program
    .command('inspect')
    .description('build a static project profile (framework, routes, scripts, tooling references)')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--format <format>', 'output format: text or json', 'text')
    .option('--output <file>', 'write the profile to a file')
    .option('--verbose', 'enable debug logging')
    .action(async (options: { project?: string; config?: string; format?: string; output?: string; verbose?: boolean }) => {
      await runInspectCommand(deps, options);
    });

  program
    .command('scan')
    .description('crawl a running site and run axe-core accessibility checks')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--base-url <url>', 'site URL to scan (defaults to project.baseUrl)')
    .option('--viewport <label>', 'configured viewport label', 'desktop-1280')
    .option('--max-pages <count>', 'maximum pages to crawl')
    .option('--max-depth <depth>', 'maximum link depth')
    .option('--output <dir>', 'report directory (defaults to reporting.outputDir)')
    .option('--format <format>', 'output format: text or json', 'text')
    .option('--verbose', 'enable debug logging')
    .action(
      async (options: {
        project?: string;
        config?: string;
        baseUrl?: string;
        viewport?: string;
        maxPages?: string;
        maxDepth?: string;
        output?: string;
        format?: string;
        verbose?: boolean;
      }) => {
        await runScanCommand(deps, options);
      },
    );

  program
    .command('tools')
    .description('detect available QA tools and their versions')
    .option('--format <format>', 'output format: text or json', 'text')
    .option('--only <ids>', 'comma-separated tool ids to check')
    .option('--timeout <ms>', 'per-tool probe timeout in milliseconds')
    .option('--verbose', 'enable debug logging')
    .action(async (options: { format?: string; only?: string; timeout?: string; verbose?: boolean }) => {
      await runToolsCommand(deps, options);
    });

  program
    .command('config')
    .description('show the effective, redacted configuration')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--format <format>', 'output format: text or json', 'text')
    .action(async (options: { project?: string; config?: string; format?: string }) => {
      await runConfigCommand(deps, options);
    });

  program.action(() => {
    program.outputHelp();
  });

  return program;
}

function exitCodeFor(error: UwqaError): number {
  if (error.code === 'CONFIG' || error.code === 'USAGE' || error.code === 'NOT_FOUND') {
    return ExitCode.ConfigError;
  }
  return ExitCode.ExecutionError;
}

function reportError(io: Io, error: unknown, verbose: boolean): number {
  if (error instanceof UwqaError) {
    io.err(`uwqa: ${error.message}\n`);
    if (verbose && error.stack !== undefined) io.err(`${error.stack}\n`);
    return exitCodeFor(error);
  }

  io.err(`uwqa: unexpected error: ${toErrorMessage(error)}\n`);
  if (verbose && error instanceof Error && error.stack !== undefined) io.err(`${error.stack}\n`);
  return ExitCode.ExecutionError;
}

export async function runCli(argv: readonly string[], options: RunCliOptions = {}): Promise<number> {
  const io = options.io ?? createStdIo();
  const deps: CliDependencies = {
    io,
    cwd: options.cwd ?? process.cwd(),
    env: options.env ?? process.env,
    probes: options.probes,
    browserProvider: options.browserProvider,
    axeBundle: options.axeBundle,
  };

  const program = buildProgram(deps);
  program.configureOutput({
    writeOut: (text) => io.out(text),
    writeErr: (text) => io.err(text),
  });
  program.exitOverride();

  try {
    await program.parseAsync([...argv], { from: 'user' });
    return ExitCode.Success;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? ExitCode.Success : ExitCode.ConfigError;
    }
    return reportError(io, error, argv.includes('--verbose'));
  }
}
