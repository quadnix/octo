import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CommandNameUtility } from '@quadnix/octo-build/command-names';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import {
  type IOctoTool,
  type OctoToolContext,
  TOOL_INPUTS,
  type ToolInput,
  type ToolOutput,
} from '../octo-tool.interface.js';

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
  command: z.enum([...LIFECYCLE_COMMANDS, ...SCAFFOLD_COMMANDS]),
  projectDirectory: TOOL_INPUTS.projectDirectory.describe(
    "The project's directory; for `create-app`, the directory the new project is created in.",
  ),
};

const OUTPUT = {
  exitCode: z.number().nullable().describe('Null when the command could not start.'),
  output: z.string().describe('The end of what the command printed.'),
};

/**
 * `run_octo`: runs one command of the project's own CLI: a lifecycle command signed in to Octo, or a `create-*`
 * scaffold. `create-app` runs the CLI of this server's version, since no project exists
 * yet.
 */
export class RunOctoTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  static readonly OUTPUT_CHARACTER_LIMIT = 12_000;

  readonly annotations = {
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
    readOnlyHint: false,
  };

  readonly description =
    'Runs one command of the octo CLI, and answers with its exit code and output: a lifecycle command in the ' +
    'project, signed in to Octo; a `create-*` command scaffolding code in the project; or `create-app`, creating a ' +
    'new project in the directory given.';

  readonly inputSchema = INPUT;

  readonly name = 'run_octo';

  readonly outputSchema = OUTPUT;

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle(input: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const directory = resolve(input.projectDirectory);
    const environment = { ...process.env };
    let program: [string, string[]];

    if (input.command === CommandNameUtility.NAMES.createAppCommand) {
      // Create the project with the CLI of this server's version.
      program = ['npx', ['--yes', `@quadnix/octo-build@${this.context.version}`, input.command, ...input.arguments]];
    } else {
      // Find the project's own CLI.
      const packages = await ProjectUtility.findInstalledPackages(directory);
      const cli = packages.find((installed) => installed.name === '@quadnix/octo-build');
      if (!cli) {
        return AnswerUtility.failure(`@quadnix/octo-build is not installed in "${directory}"!`);
      }
      program = [process.execPath, [join(cli.directory, cli.bin.octo), input.command, ...input.arguments]];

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
    }

    // Run the command, keeping the end of what it printed.
    const output: ToolOutput<typeof OUTPUT> = await new Promise((resolveRun) => {
      const child = spawn(program[0], program[1], {
        cwd: directory,
        env: environment,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let printed = '';
      const keep = (chunk: Buffer): void => {
        printed = (printed + chunk.toString()).slice(-RunOctoTool.OUTPUT_CHARACTER_LIMIT);
      };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      child.on('error', (error) => resolveRun({ exitCode: null, output: error.message }));
      child.on('close', (code) => resolveRun({ exitCode: code, output: printed }));
    });

    const text = `octo ${[input.command, ...input.arguments].join(' ')} exited with ${output.exitCode}.\n\n${output.output}`;
    return output.exitCode === 0 ? AnswerUtility.success(text, output) : AnswerUtility.failure(text);
  }
}
