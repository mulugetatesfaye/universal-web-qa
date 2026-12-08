#!/usr/bin/env node
import { runCli } from './cli.js';
import { createStdIo } from './io.js';

const exitCode = await runCli(process.argv.slice(2), { io: createStdIo() });
process.exitCode = exitCode;
