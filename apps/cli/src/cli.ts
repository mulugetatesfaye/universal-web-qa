import { Command, CommanderError } from 'commander';
import { UWQA_VERSION, UwqaError, toErrorMessage } from '@uwqa/shared';
import { runConfigCommand } from './commands/config.js';
import { runFindingsListCommand, runFindingsUpdateCommand } from './commands/findings.js';
import { runInitCommand } from './commands/init.js';
import { runInspectCommand } from './commands/inspect.js';
import { runReportCommand } from './commands/report.js';
import { runRunCommand } from './commands/run.js';
import { runScanCommand } from './commands/scan.js';
import { runToolsCommand } from './commands/tools.js';
import { runVisualApproveCommand } from './commands/visual.js';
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
    .command('run')
    .description('run enabled audit modules (accessibility, responsive, performance, visual, compatibility, passive security, API), reconcile findings, and render reports')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--base-url <url>', 'site URL to scan (defaults to project.baseUrl)')
    .option('--viewport <label>', 'primary configured viewport label', 'desktop-1280')
    .option('--viewports <labels>', 'comma-separated responsive and visual viewport labels')
    .option('--browsers <engines>', 'comma-separated compatibility engines (chromium, firefox, webkit)')
    .option('--max-pages <count>', 'maximum pages to crawl')
    .option('--max-depth <depth>', 'maximum link depth')
    .option('--output <dir>', 'report directory (defaults to reporting.outputDir)')
    .option('--format <format>', 'console output: text or json', 'text')
    .option('--report-formats <formats>', 'comma-separated report formats (json, markdown, html)')
    .option('--verbose', 'enable debug logging')
    .action(
      async (options: {
        project?: string;
        config?: string;
        baseUrl?: string;
        viewport?: string;
        viewports?: string;
        browsers?: string;
        maxPages?: string;
        maxDepth?: string;
        output?: string;
        format?: string;
        reportFormats?: string;
        verbose?: boolean;
      }) => {
        await runRunCommand(deps, options);
      },
    );

  program
    .command('report [runId]')
    .description('render a Markdown, HTML, or JSON report for a run (latest by default)')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--format <format>', 'report format: markdown, html, or json', 'markdown')
    .option('--output <file>', 'write the report to a file inside the project')
    .option('--output-dir <dir>', 'directory containing runs (defaults to reporting.outputDir)')
    .option('--latest', 'select the most recently finished run')
    .option('--stdout', 'print the report instead of writing a file')
    .option('--force', 'overwrite an existing --output file')
    .option('--verbose', 'enable debug logging')
    .action(
      async (
        runId: string | undefined,
        options: {
          project?: string;
          config?: string;
          format?: string;
          output?: string;
          outputDir?: string;
          latest?: boolean;
          stdout?: boolean;
          force?: boolean;
          verbose?: boolean;
        },
      ) => {
        await runReportCommand(deps, runId, options);
      },
    );

  const visual = program
    .command('visual')
    .description('manage approval-gated visual baselines');

  visual
    .command('approve [runId]')
    .description('approve the visual captures from a run as new baselines (requires --confirm)')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--from <runId>', 'run id whose captured screenshots should become baselines')
    .option('--output-dir <dir>', 'directory containing runs (defaults to reporting.outputDir)')
    .option('--baseline-dir <dir>', 'baseline directory (defaults to visual.baselineDir)')
    .option('--latest', 'approve captures from the most recently finished run')
    .option('--confirm', 'confirm the baseline update; this is never implied by --yes')
    .option('--verbose', 'enable debug logging')
    .action(
      async (
        runId: string | undefined,
        options: {
          project?: string;
          config?: string;
          from?: string;
          outputDir?: string;
          baselineDir?: string;
          latest?: boolean;
          confirm?: boolean;
          verbose?: boolean;
        },
      ) => {
        await runVisualApproveCommand(deps, runId, options);
      },
    );

  visual.action(() => {
    visual.outputHelp();
  });

  const findings = program
    .command('findings')
    .description('list and triage persisted findings');

  findings
    .command('list')
    .description('list persisted findings')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--output-dir <dir>', 'directory containing findings.json (defaults to reporting.outputDir)')
    .option('--status <status>', 'filter by lifecycle status')
    .option('--format <format>', 'output format: text or json', 'text')
    .option('--verbose', 'enable debug logging')
    .action(
      async (options: {
        project?: string;
        config?: string;
        outputDir?: string;
        status?: string;
        format?: string;
        verbose?: boolean;
      }) => {
        await runFindingsListCommand(deps, options);
      },
    );

  findings
    .command('update <id>')
    .description('transition a finding to a new lifecycle status')
    .option('--project <dir>', 'project directory (defaults to the current directory)')
    .option('--config <path>', 'explicit configuration file')
    .option('--output-dir <dir>', 'directory containing findings.json (defaults to reporting.outputDir)')
    .option('--status <status>', 'new status: open, confirmed, false-positive, fixed, or verified')
    .option('--note <text>', 'reason or verification note recorded in history')
    .option('--format <format>', 'output format: text or json', 'text')
    .option('--verbose', 'enable debug logging')
    .action(
      async (
        id: string,
        options: {
          project?: string;
          config?: string;
          outputDir?: string;
          status?: string;
          note?: string;
          format?: string;
          verbose?: boolean;
        },
      ) => {
        await runFindingsUpdateCommand(deps, id, options);
      },
    );

  findings.action(() => {
    findings.outputHelp();
  });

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
    lighthouseRunner: options.lighthouseRunner,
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
