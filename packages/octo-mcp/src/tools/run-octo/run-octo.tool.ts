import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CommandNameUtility } from '@quadnix/octo-build/command-names';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, type OctoToolContext, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

/**
 * The commands of a run, which read the state provider and sign in to it.
 */
const LIFECYCLE_COMMANDS: string[] = [
  CommandNameUtility.NAMES.generateCommand,
  CommandNameUtility.NAMES.validateCommand,
  CommandNameUtility.NAMES.lockCommand,
  CommandNameUtility.NAMES.applyCommand,
  CommandNameUtility.NAMES.commitCommand,
  CommandNameUtility.NAMES.unlockCommand,
];

/**
 * The commands that read the project's code alone.
 */
const CHECK_COMMANDS: string[] = [CommandNameUtility.NAMES.checkRulesCommand];

/**
 * The commands scaffolding code into the project, and `create-app`, which creates one.
 */
const SCAFFOLD_COMMANDS: string[] = [
  CommandNameUtility.NAMES.createAnchorCommand,
  CommandNameUtility.NAMES.createExternalResourceCommand,
  CommandNameUtility.NAMES.createModelCommand,
  CommandNameUtility.NAMES.createModuleCommand,
  CommandNameUtility.NAMES.createOverlayCommand,
  CommandNameUtility.NAMES.createTerraformResourceCommand,
  CommandNameUtility.NAMES.createAppCommand,
];

const INPUT = {
  arguments: z.array(z.string()).default([]).describe('The flags after the command, such as ["--allowDestroy"].'),
  command: z.enum([...CHECK_COMMANDS, ...LIFECYCLE_COMMANDS, ...SCAFFOLD_COMMANDS]),
  projectDirectory: TOOL_INPUTS.projectDirectory.describe(
    "The project's directory; for `create-app`, the directory the new project is created in.",
  ),
};

/**
 * `run_octo`: runs one command of the project's own CLI: `check-rules`, a lifecycle command signed in to Octo, or a
 * `create-*` scaffold. It answers with the exit code and stdout whole, and names the files holding everything the command
 * recorded. `create-app` runs the CLI of this server's version, since no project exists
 * yet.
 */
export class RunOctoTool implements IOctoTool<typeof INPUT> {
  readonly annotations = {
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
    readOnlyHint: false,
  };

  readonly description =
    'Runs one command of the octo CLI, and answers with its exit code and stdout, ' +
    'naming the files holding the rest: a lifecycle command or `check-rules` in the ' +
    'project, signed in to Octo; a `create-*` command scaffolding code in the project; or `create-app`, creating a ' +
    'new project in the directory given.';

  readonly inputSchema = INPUT;

  readonly name = 'run_octo';

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle(input: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const directory = resolve(input.projectDirectory);
    const prepared = await this.prepare(input, directory);
    if (!prepared) {
      return AnswerUtility.failure(`@quadnix/octo-build is not installed in "${directory}"!`);
    }

    // Run the command, keeping stdout whole.
    const { environment, program, statePath } = prepared;
    const previousCommand = statePath ? await JournalUtility.readLastCommand(statePath) : undefined;
    const output = await this.execute(program, directory, environment);

    // Name where everything the command recorded is, when it recorded a command of its own.
    const lastCommand = statePath ? await JournalUtility.readLastCommand(statePath) : undefined;
    const files =
      statePath && lastCommand && lastCommand.commandId !== previousCommand?.commandId
        ? await JournalUtility.findCommandFiles(statePath, lastCommand)
        : [];
    const notice =
      files.length > 0
        ? `\n\nThe full output is in ${files.join(', ')} on disk; \`read\` "run:last" for the errors a failure recorded.`
        : '';

    const text = `octo ${[input.command, ...input.arguments].join(' ')} exited with ${output.exitCode}.\n\n${output.stdout}${notice}`;
    return output.exitCode === 0 ? AnswerUtility.success(text) : AnswerUtility.failure(text);
  }

  /**
   * Runs `program` in `directory`, keeping its stdout whole; an exit code of `null` says it could not start.
   */
  private execute(
    [file, args]: [string, string[]],
    directory: string,
    environment: NodeJS.ProcessEnv,
  ): Promise<{ exitCode: number | null; stdout: string }> {
    return new Promise((resolveRun) => {
      const child = spawn(file, args, { cwd: directory, env: environment, stdio: ['ignore', 'pipe', 'ignore'] });
      let stdout = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.on('error', (error) => resolveRun({ exitCode: null, stdout: error.message }));
      child.on('close', (code) => resolveRun({ exitCode: code, stdout }));
    });
  }

  /**
   * The program to run for the command, the environment to run it in, and the state directory whose journal records
   * it, which only a lifecycle command has. `undefined` when the project has no CLI installed.
   */
  private async prepare(
    input: ToolInput<typeof INPUT>,
    directory: string,
  ): Promise<{ environment: NodeJS.ProcessEnv; program: [string, string[]]; statePath?: string } | undefined> {
    const environment = { ...process.env };

    // Create the project with the CLI of this server's version.
    if (input.command === CommandNameUtility.NAMES.createAppCommand) {
      const args = ['--yes', `@quadnix/octo-build@${this.context.version}`, input.command, ...input.arguments];
      return { environment, program: ['npx', args] };
    }

    // Find the project's own CLI.
    const packages = await ProjectUtility.findInstalledPackages(directory);
    const cli = packages.find((installed) => installed.name === '@quadnix/octo-build');
    if (!cli) {
      return undefined;
    }
    const program: [string, string[]] = [
      process.execPath,
      [join(cli.directory, cli.bin.octo), input.command, ...input.arguments],
    ];

    // Sign the CLI in to Octo, for a lifecycle command of a project whose state is remote.
    const stateProvider = LIFECYCLE_COMMANDS.includes(input.command)
      ? await ProjectUtility.readStateProvider(directory)
      : undefined;
    if (stateProvider?.type === 'RemoteStateProvider' && stateProvider.sessionEnvironmentVariable) {
      const credential = await CredentialUtility.read(stateProvider.environment);
      if (credential) {
        environment[stateProvider.sessionEnvironmentVariable] = credential.session;
      }
    }
    return {
      environment,
      program,
      statePath: stateProvider && stateProvider.type !== 'TestStateProvider' ? stateProvider.statePath : undefined,
    };
  }
}
