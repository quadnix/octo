#!/usr/bin/env node

/**
 * Runs the `octo` command line, registering every command with yargs. It is the `octo` binary a project runs.
 */

import * as process from 'process';
import chalk from 'chalk';
import yargs from 'yargs/yargs';
import { applyCommand } from './commands/apply/index.js';
import { buildCommand } from './commands/build/index.js';
import { checkRulesCommand } from './commands/check-rules/index.js';
import { commitCommand } from './commands/commit/index.js';
import { createAnchorCommand } from './commands/create-anchor/index.js';
import { createAppCommand } from './commands/create-app/index.js';
import { createExternalResourceCommand } from './commands/create-external-resource/index.js';
import { createModelCommand } from './commands/create-model/index.js';
import { createModuleCommand } from './commands/create-module/index.js';
import { createOverlayCommand } from './commands/create-overlay/index.js';
import { createTerraformResourceCommand } from './commands/create-terraform-resource/index.js';
import { generateCommand } from './commands/generate/index.js';
import { getResponseCommand } from './commands/get-response/index.js';
import { lockCommand } from './commands/lock/index.js';
import { runActionCommand } from './commands/run-action/index.js';
import { unlockCommand } from './commands/unlock/index.js';
import { validateCommand } from './commands/validate/index.js';

const PROGRAM_NAME = 'octo';

// Refuse Windows, where octo is not supported.
if (process.platform === 'win32') {
  console.error(chalk.red('Octo does not run on Windows! Run it inside WSL, where it runs as on Linux.'));
  process.exit(1);
}

const parser = yargs(process.argv.slice(2))
  .scriptName(PROGRAM_NAME)
  .usage(chalk.green('Usage: $0 <command> [options]'))
  .demandCommand(1, 'Please specify a command.')
  .help()
  .alias('h', 'help')
  .version()
  .alias('v', 'version');

parser.command(createAnchorCommand);
parser.command(createAppCommand);
parser.command(createExternalResourceCommand);
parser.command(createModelCommand);
parser.command(createModuleCommand);
parser.command(createOverlayCommand);
parser.command(createTerraformResourceCommand);
parser.command(applyCommand);
parser.command(buildCommand);
parser.command(checkRulesCommand);
parser.command(commitCommand);
parser.command(generateCommand);
parser.command(getResponseCommand);
parser.command(lockCommand);
parser.command(runActionCommand);
parser.command(unlockCommand);
parser.command(validateCommand);

await parser.argv;
