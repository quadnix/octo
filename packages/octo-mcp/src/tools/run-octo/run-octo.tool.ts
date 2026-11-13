import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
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

const INPUT = {
  arguments: z.array(z.string()).default([]).describe('The flags after the command, such as ["--allowDestroy"].'),
  command: z.enum(['generate', 'validate', 'lock', 'apply', 'commit', 'unlock']),
  destroyConfirmedByUser: z
    .boolean()
    .optional()
    .describe('True only when the user read the deletions and agreed to them, where they could not be asked here.'),
  projectDirectory: TOOL_INPUTS.projectDirectory,
};

const OUTPUT = {
  exitCode: z.number().nullable().describe('Null when the command could not start.'),
  output: z.string().describe('The end of what the command printed.'),
};

/**
 * `run_octo`: runs one lifecycle command of the project's own CLI, signed in, asking the user before a destroy.
 */
export class RunOctoTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  static readonly OUTPUT_CHARACTER_LIMIT = 12_000;

  readonly description =
    'Runs one command of the installed octo CLI in the project, signed in to Octo, and answers with its ' +
    'exit code and output. `--allowDestroy` is passed only once the user agreed to the deletions.';

  readonly inputSchema = INPUT;

  readonly name = 'run_octo';

  readonly outputSchema = OUTPUT;

  constructor(private readonly context: OctoToolContext) {}

  async handle(input: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const packages = await ProjectUtility.findInstalledPackages(input.projectDirectory);
    const cli = packages.find((installed) => installed.name === '@quadnix/octo-build');
    if (!cli) {
      return AnswerUtility.failure(`@quadnix/octo-build is not installed in "${input.projectDirectory}"!`);
    }
    const stateProvider = await ProjectUtility.readStateProvider(input.projectDirectory);
    if (!stateProvider) {
      return AnswerUtility.failure(`No octo.yaml in "${input.projectDirectory}"!`);
    }

    // Ask the user before a destroy, where the client can ask them.
    if (input.arguments.includes('--allowDestroy')) {
      const server = this.context.server.server;
      const capabilities = server.getClientCapabilities()?.elicitation;
      if (capabilities && (capabilities.form || !capabilities.url)) {
        const result = await server.elicitInput({
          message:
            `octo ${input.command} --allowDestroy deletes what the validate report lists as DELETE or REPLACE, ` +
            'and data those resources hold is lost. Allow it?',
          requestedSchema: {
            properties: { allowDestroy: { description: 'Delete those resources.', title: 'Allow', type: 'boolean' } },
            required: ['allowDestroy'],
            type: 'object',
          },
        });
        if (result.action !== 'accept' || result.content?.allowDestroy !== true) {
          return AnswerUtility.failure('The user did not allow the deletions, so nothing ran.');
        }
      } else if (!input.destroyConfirmedByUser) {
        return AnswerUtility.failure(
          'Refusing --allowDestroy: show the user every DELETE and REPLACE the validate report lists, ask them, ' +
            'and call again with destroyConfirmedByUser only once they agreed.',
        );
      }
    }

    // Sign the CLI in, where the definition reads the session from `env`.
    const environment = { ...process.env };
    if (stateProvider.type === 'RemoteStateProvider' && stateProvider.sessionEnvironmentKey) {
      const credential = await CredentialUtility.read(stateProvider.environment);
      if (!credential) {
        return AnswerUtility.failure(`Not signed in to Octo (${stateProvider.environment})! Call \`sign_in\` first.`);
      }
      environment[`OCTO_ENV_${stateProvider.sessionEnvironmentKey}`] = credential.session;
    }

    // Run the command, keeping the end of what it printed.
    const startedAt = Date.now();
    const output: ToolOutput<typeof OUTPUT> = await new Promise((resolveRun) => {
      const child = spawn(
        process.execPath,
        [join(cli.directory, 'dist', 'index.js'), input.command, ...input.arguments],
        { cwd: resolve(input.projectDirectory), env: environment, stdio: ['ignore', 'pipe', 'pipe'] },
      );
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

    // Point at the journal, where the command wrote one before it failed.
    const lastCommand = await JournalUtility.readLastCommand(stateProvider.statePath);
    return AnswerUtility.failure(
      lastCommand && lastCommand.startedAt >= startedAt
        ? `${text}\n\nCall \`explain_last_run\` for what the journal recorded.`
        : text,
    );
  }
}
