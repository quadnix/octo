import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CommandNameUtility } from '@quadnix/octo-build/command-names';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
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
  destroyConfirmedByUser: z
    .boolean()
    .optional()
    .describe('True only when the user read the deletions and agreed to them, where they could not be asked here.'),
  projectDirectory: TOOL_INPUTS.projectDirectory.describe(
    "The project's directory; for `create-app`, the directory the new project is created in.",
  ),
};

const OUTPUT = {
  exitCode: z.number().nullable().describe('Null when the command could not start.'),
  output: z.string().describe('The end of what the command printed.'),
};

/**
 * `run_octo`: runs one command of the project's own CLI: a lifecycle command signed in, asking the user before a
 * destroy, or a `create-*` scaffold. `create-app` runs the CLI of this server's version, since no project exists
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
    'new project in the directory given. `--allowDestroy` is passed only once the user agreed to the deletions.';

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
    if (!existsSync(directory)) {
      return AnswerUtility.failure(`No directory "${directory}"!`);
    }
    const environment = { ...process.env };
    let program: [string, string[]];
    let statePath: string | undefined;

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

      // Ask before a destroy, and sign the CLI in, for a lifecycle command.
      if (LIFECYCLE_COMMANDS.includes(input.command)) {
        const stateProvider = await ProjectUtility.readStateProvider(directory);
        if (!stateProvider) {
          return AnswerUtility.failure(`No octo.yaml in "${directory}"!`);
        }
        statePath = stateProvider.type === 'TestStateProvider' ? undefined : stateProvider.statePath;
        const refusal = await this.confirmDestroy(input);
        if (refusal) {
          return refusal;
        }
        if (stateProvider.type === 'RemoteStateProvider' && stateProvider.sessionEnvironmentVariable) {
          const credential = await CredentialUtility.read(stateProvider.environment);
          if (!credential) {
            return AnswerUtility.failure(
              `Not signed in to Octo (${stateProvider.environment})! Call \`sign_in\` first.`,
            );
          }
          environment[stateProvider.sessionEnvironmentVariable] = credential.session;
        }
      }
    }

    // Run the command, keeping the end of what it printed.
    const startedAt = Date.now();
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
    if (output.exitCode === 0) {
      return AnswerUtility.success(text, output);
    }

    // Point at the journal, where a lifecycle command wrote one before it failed.
    const lastCommand = statePath ? await JournalUtility.readLastCommand(statePath) : undefined;
    return AnswerUtility.failure(
      lastCommand && lastCommand.startedAt >= startedAt
        ? `${text}\n\n\`read\` "run:${lastCommand.commandId}" with \`projectDirectory\` for what the journal recorded.`
        : text,
    );
  }

  /**
   * A refusal when `--allowDestroy` lacks the user's consent: asked here where the client can ask, else
   * confirmed by the agent. `undefined` when the command may run.
   */
  private async confirmDestroy(input: ToolInput<typeof INPUT>): Promise<CallToolResult | undefined> {
    if (!input.arguments.includes('--allowDestroy')) {
      return undefined;
    }

    const server = this.context.server.server;
    const capabilities = server.getClientCapabilities()?.elicitation;
    if (capabilities && (capabilities.form || !capabilities.url)) {
      const result = await server.elicitInput({
        message: 'Delete what validate lists as DELETE or REPLACE? Their data is lost.',
        requestedSchema: {
          properties: { allowDestroy: { description: 'Delete those resources.', title: 'Allow', type: 'boolean' } },
          required: ['allowDestroy'],
          type: 'object',
        },
      });
      return result.action === 'accept' && result.content?.allowDestroy === true
        ? undefined
        : AnswerUtility.failure('The user did not allow the deletions, so nothing ran.');
    }
    return input.destroyConfirmedByUser
      ? undefined
      : AnswerUtility.failure(
          'Refusing --allowDestroy: show the user every DELETE and REPLACE the validate report lists, ask them, ' +
            'and call again with destroyConfirmedByUser only once they agreed.',
        );
  }
}
