import type { Argv } from 'yargs';
import {
  type ApplyCommandArguments,
  type BuildCommandArguments,
  type CommitCommandArguments,
  type CreateAnchorCommandArguments,
  type CreateAppCommandArguments,
  type CreateExternalResourceCommandArguments,
  type CreateModelCommandArguments,
  type CreateModuleCommandArguments,
  type CreateOverlayCommandArguments,
  type CreateTerraformResourceCommandArguments,
  type GenerateCommandArguments,
  type GetResponseCommandArguments,
  type LockCommandArguments,
  type RunActionCommandArguments,
  type UnlockCommandArguments,
  type ValidateCommandArguments,
  applyCommand,
  buildCommand,
  checkRulesCommand,
  commitCommand,
  createAnchorCommand,
  createAppCommand,
  createExternalResourceCommand,
  createModelCommand,
  createModuleCommand,
  createOverlayCommand,
  createTerraformResourceCommand,
  generateCommand,
  getResponseCommand,
  lockCommand,
  runActionCommand,
  unlockCommand,
  validateCommand,
} from './index.js';
import * as commands from './index.js';

/**
 * Each command with the members of its arguments type, which the compiler holds to exactly that type's keys.
 */
const COMMANDS: { command: { builder?: (yargs: Argv) => Argv; command: string }; members: string[] }[] = [
  {
    command: applyCommand,
    members: Object.keys({
      allowDestroy: true,
      autoApprove: true,
      lockId: true,
      terraformBinary: true,
      terragruntBinary: true,
      terragruntDir: true,
      timeoutInMs: true,
    } satisfies Record<keyof ApplyCommandArguments, true>),
  },
  {
    command: buildCommand,
    members: Object.keys({
      buildFilePath: true,
      concurrency: true,
      dryRun: true,
      logsDir: true,
      sourcePath: true,
      timeout: true,
    } satisfies Record<keyof BuildCommandArguments, true>),
  },
  { command: checkRulesCommand, members: [] },
  {
    command: commitCommand,
    members: Object.keys({
      lockId: true,
      partial: true,
      terraformBinary: true,
      terragruntBinary: true,
      terragruntDir: true,
      timeoutInMs: true,
    } satisfies Record<keyof CommitCommandArguments, true>),
  },
  {
    command: createAnchorCommand,
    members: Object.keys({
      family: true,
      name: true,
      package: true,
      path: true,
      type: true,
    } satisfies Record<keyof CreateAnchorCommandArguments, true>),
  },
  {
    command: createAppCommand,
    members: Object.keys({ name: true, path: true, template: true } satisfies Record<
      keyof CreateAppCommandArguments,
      true
    >),
  },
  {
    command: createExternalResourceCommand,
    members: Object.keys({ name: true, package: true, path: true } satisfies Record<
      keyof CreateExternalResourceCommandArguments,
      true
    >),
  },
  {
    command: createModelCommand,
    members: Object.keys({ name: true, package: true, path: true, type: true } satisfies Record<
      keyof CreateModelCommandArguments,
      true
    >),
  },
  {
    command: createModuleCommand,
    members: Object.keys({ name: true, package: true, path: true, type: true } satisfies Record<
      keyof CreateModuleCommandArguments,
      true
    >),
  },
  {
    command: createOverlayCommand,
    members: Object.keys({ name: true, overlay: true, package: true, path: true, type: true } satisfies Record<
      keyof CreateOverlayCommandArguments,
      true
    >),
  },
  {
    command: createTerraformResourceCommand,
    members: Object.keys({ name: true, package: true, path: true } satisfies Record<
      keyof CreateTerraformResourceCommandArguments,
      true
    >),
  },
  {
    command: generateCommand,
    members: Object.keys({ outputDir: true } satisfies Record<keyof GenerateCommandArguments, true>),
  },
  {
    command: getResponseCommand,
    members: Object.keys({ resourceId: true } satisfies Record<keyof GetResponseCommandArguments, true>),
  },
  { command: lockCommand, members: Object.keys({ lockId: true } satisfies Record<keyof LockCommandArguments, true>) },
  {
    command: runActionCommand,
    members: Object.keys({ input: true, resourceId: true } satisfies Record<keyof RunActionCommandArguments, true>),
  },
  {
    command: unlockCommand,
    members: Object.keys({ lockId: true } satisfies Record<keyof UnlockCommandArguments, true>),
  },
  {
    command: validateCommand,
    members: Object.keys({
      terraformBinary: true,
      terragruntBinary: true,
      terragruntDir: true,
      timeoutInMs: true,
    } satisfies Record<keyof ValidateCommandArguments, true>),
  },
];

describe('commands UT', () => {
  describe('builder()', () => {
    it('should cover every command the package exports', () => {
      expect(new Set(COMMANDS.map(({ command }) => command))).toEqual(new Set(Object.values(commands)));
    });

    it.each(COMMANDS.map(({ command, members }) => [command.command, command, members]))(
      'should declare the flags of %s as the members of its arguments type',
      (_name, command, members) => {
        // Record each flag the builder declares.
        const flags: string[] = [];
        const recorder = {
          option: (key: string): typeof recorder => {
            flags.push(key);
            return recorder;
          },
        };
        command.builder?.(recorder as unknown as Argv);

        expect(flags.sort()).toEqual([...members].sort());
      },
    );
  });
});
