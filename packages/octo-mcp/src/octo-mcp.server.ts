import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
// eslint-disable-next-line import/no-unresolved
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { type Environment, StatePhase } from '@quadnix-private/octo-backend-state-management-service-sdk';
import { z } from 'zod';
import { BackendUtility } from './utilities/backend/backend.utility.js';
import { CredentialUtility } from './utilities/credential/credential.utility.js';
import { JournalUtility } from './utilities/journal/journal.utility.js';
import { type ProjectStateProvider, ProjectUtility } from './utilities/project/project.utility.js';

/**
 * A bot session request this process asked for and has not claimed yet.
 */
type PendingSignIn = { claimSecret: string; environment: Environment; expiresAt: number; requestCode: string };

const ENVIRONMENT = z.enum(['local', 'production']).optional();

const PROJECT_DIRECTORY = z.string().describe("The directory holding the project's octo.yaml.");

/**
 * The MCP server an agent runs to work with octo: it reads the installed packages' docs, signs in to
 * Octo, explains what the last command did, shows the graph, and runs the installed CLI.
 */
export class OctoMcpServer {
  static readonly INSTRUCTIONS = [
    'Octo turns the intent written in octo.yaml into Terraform, and applies it. Work with it this way.',
    '1. Start with `status` for the project. It names the installed @quadnix packages and their versions, ' +
      'the Terraform and Terragrunt binaries, the state provider, and whether you are signed in.',
    '2. Before answering anything about octo, call `read_docs` for the index of the installed packages, and ' +
      'open only the files a task needs. They describe the installed version; trust them over what you remember.',
    '3. A run is `generate`, `validate`, `lock`, `apply`, then `commit`. Run each with `run_octo`, which runs ' +
      'the installed CLI signed in. Change infrastructure only through octo.yaml and the CLI; never edit the ' +
      'state directory or the Terraform octo generates.',
    '4. Read the whole `validate` report before `apply`. Never add `--allowDestroy` on your own: show the ' +
      'user every DELETE and REPLACE the report lists, and ask. `run_octo` asks the user itself where it can.',
    '5. When a command fails, call `explain_last_run` first, then look the error up in the errors.md of the ' +
      'package that threw it and in the troubleshooting page.',
    '6. Remote state needs Octo sign-in. Call `sign_in`, give the user the link and the code, and call ' +
      '`finish_sign_in` once they say they approved it.',
    '7. Every call to Octo costs the organization credits. Call `status` and `explain_last_run` once per ' +
      'question, never in a loop.',
    '8. To show the user the infrastructure graph, call `show_graph`.',
  ].join('\n');

  static readonly OCTO_COMMANDS = ['generate', 'validate', 'lock', 'apply', 'commit', 'unlock'] as const;

  static readonly OUTPUT_CHARACTER_LIMIT = 12_000;

  /**
   * The server, to connect to a transport.
   */
  get mcpServer(): McpServer {
    return this.server;
  }

  private pendingSignIn: PendingSignIn | undefined;

  private readonly server: McpServer;

  constructor(version: string) {
    this.server = new McpServer({ name: 'octo', version }, { instructions: OctoMcpServer.INSTRUCTIONS });

    this.server.registerTool(
      'status',
      {
        description:
          'What octo a project runs: its installed @quadnix packages, Node, Terraform and Terragrunt, its state ' +
          'provider, whether you are signed in to it, and who holds its lock.',
        inputSchema: { projectDirectory: PROJECT_DIRECTORY },
      },
      ({ projectDirectory }) => this.status(projectDirectory),
    );
    this.server.registerTool(
      'read_docs',
      {
        description:
          'Without `file`, the index of every installed @quadnix package: its pages, errors, commands and ' +
          'changelog. With `file`, one of them, named as the index names it, such as ' +
          '"@quadnix/octo-build/pages/docs/using-octo/troubleshooting.mdx".',
        inputSchema: { file: z.string().optional(), projectDirectory: PROJECT_DIRECTORY },
      },
      ({ file, projectDirectory }) => this.readDocs(projectDirectory, file),
    );
    this.server.registerTool(
      'explain_last_run',
      {
        description:
          "How the project's newest octo command ended: its errors, the step octo names next, what Terraform " +
          'wrote to stderr, and, for remote state, who holds the lock.',
        inputSchema: { projectDirectory: PROJECT_DIRECTORY },
      },
      ({ projectDirectory }) => this.explainLastRun(projectDirectory),
    );
    this.server.registerTool(
      'run_octo',
      {
        description:
          'Runs one command of the installed octo CLI in the project, signed in to Octo, and answers with its ' +
          'exit code and output. `--allowDestroy` is passed only once the user agreed to the deletions.',
        inputSchema: {
          arguments: z
            .array(z.string())
            .default([])
            .describe('The flags after the command, such as ["--allowDestroy"].'),
          command: z.enum(OctoMcpServer.OCTO_COMMANDS),
          destroyConfirmedByUser: z
            .boolean()
            .optional()
            .describe(
              'True only when the user read the deletions and agreed to them, where they could not be asked here.',
            ),
          projectDirectory: PROJECT_DIRECTORY,
        },
      },
      (input) => this.runOcto(input),
    );
    this.server.registerTool(
      'show_graph',
      {
        description:
          "Opens the graph of the project's newest sealed state in the Octo web app, and answers with its link.",
        inputSchema: { projectDirectory: PROJECT_DIRECTORY },
      },
      ({ projectDirectory }) => this.showGraph(projectDirectory),
    );
    this.server.registerTool(
      'sign_in',
      {
        description:
          'Starts signing the agent in to Octo: answers with a link and a code the user approves in the web app ' +
          'with one of their Personal Access Tokens. Call `finish_sign_in` once they did.',
        inputSchema: { environment: ENVIRONMENT },
      },
      ({ environment }) => this.signIn(environment ?? 'production'),
    );
    this.server.registerTool(
      'finish_sign_in',
      {
        description: 'Finishes signing in, once the user approved the code `sign_in` showed them.',
        inputSchema: {},
      },
      () => this.finishSignIn(),
    );
    this.server.registerTool(
      'sign_out',
      {
        description: 'Forgets the session this machine holds for an environment. The token itself stays.',
        inputSchema: { environment: ENVIRONMENT },
      },
      ({ environment }) => this.signOut(environment ?? 'production'),
    );
  }

  private answer(text: string, isError = false): CallToolResult {
    return { content: [{ text, type: 'text' }], ...(isError ? { isError } : {}) };
  }

  /**
   * Who holds the app's lock, for remote state this machine is signed in to.
   */
  private async describeLock(stateProvider: ProjectStateProvider): Promise<string> {
    if (stateProvider.type !== 'RemoteStateProvider') {
      return 'State is local, so no lock is shared.';
    }
    const credential = await CredentialUtility.read(stateProvider.environment);
    if (!credential) {
      return 'Sign in to read who holds the lock.';
    }

    const client = BackendUtility.createStateManagementServiceClient(stateProvider.environment);
    const response = await client.getAppLocks(stateProvider.organizationId, stateProvider.appId, {
      headers: { 'x-session-id': credential.session },
    });
    if (!BackendUtility.isSuccess(response)) {
      return `Cannot read the lock: ${BackendUtility.readErrorMessage(response)}`;
    }
    const [lock] = response.data.locks;
    return lock
      ? `The app is locked with lock ID "${lock.lockId}", taken by "${lock.context}" at ` +
          `${this.formatInstant(lock.takenAt)}.`
      : 'The app is not locked.';
  }

  private async explainLastRun(projectDirectory: string): Promise<CallToolResult> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return this.answer(`No octo.yaml in "${projectDirectory}"!`, true);
    }

    // Read the newest journal.
    const summary = await JournalUtility.readLastCommand(stateProvider.statePath);
    const lines: string[] = [];
    if (!summary) {
      lines.push(`No octo command has run in this project yet: "${stateProvider.statePath}" holds no journal.`);
    } else {
      lines.push(
        `Last command: octo ${summary.command} (${summary.commandId}), octo ${summary.octoVersion ?? 'unknown'}, ` +
          `started ${this.formatInstant(summary.startedAt)}, ${summary.outcome}.`,
      );
      lines.push(...summary.errors.map((error) => `Error: ${error}`));
      if (summary.nextStep) {
        lines.push(`Octo names the next step: ${summary.nextStep}`);
      }
      if (summary.terraformErrors.length > 0) {
        lines.push('Terraform and Terragrunt wrote this to stderr last:', ...summary.terraformErrors);
      }
    }

    // Name the lock holder of a remote state.
    lines.push(await this.describeLock(stateProvider));
    return this.answer(lines.join('\n'));
  }

  private async finishSignIn(): Promise<CallToolResult> {
    const pendingSignIn = this.pendingSignIn;
    if (!pendingSignIn || pendingSignIn.expiresAt <= Date.now()) {
      return this.answer('No sign-in is waiting to finish! Call `sign_in` first.', true);
    }

    const client = BackendUtility.createAccountServiceClient(pendingSignIn.environment);
    const response = await client.claimBotSessionRequest(pendingSignIn.requestCode, {
      claimSecret: pendingSignIn.claimSecret,
    });
    if (response.status === 409) {
      return this.answer(
        `The code ${pendingSignIn.requestCode} is not approved yet. Ask the user to approve it, then call ` +
          '`finish_sign_in` again.',
        true,
      );
    }
    if (!BackendUtility.isSuccess(response)) {
      this.pendingSignIn = undefined;
      return this.answer(`Sign-in failed: ${BackendUtility.readErrorMessage(response)} Call \`sign_in\` again.`, true);
    }

    await CredentialUtility.write(pendingSignIn.environment, {
      botName: response.data.botName,
      expiresAt: response.data.expiresAt,
      session: response.data.session,
    });
    this.pendingSignIn = undefined;
    return this.answer(
      `Signed in to Octo (${pendingSignIn.environment}) as the token "${response.data.botName}", until ` +
        `${this.formatInstant(response.data.expiresAt)}.`,
    );
  }

  /**
   * An instant, in Unix milliseconds, as a person reads it.
   */
  private formatInstant(instant: number): string {
    // eslint-disable-next-line no-restricted-syntax
    return new Date(instant).toISOString();
  }

  private openInBrowser(url: string): void {
    const [command, ...commandArguments] =
      process.platform === 'darwin'
        ? ['open', url]
        : process.platform === 'win32'
          ? ['cmd', '/c', 'start', '', url]
          : ['xdg-open', url];
    spawn(command, commandArguments, { detached: true, stdio: 'ignore' })
      .on('error', () => undefined)
      .unref();
  }

  private readBinaryVersion(binary: string, versionArgument: string): Promise<string> {
    return new Promise((resolveVersion) => {
      execFile(binary, [versionArgument], { timeout: 10_000 }, (error, stdout) => {
        resolveVersion(error ? 'not found on PATH' : (stdout.split('\n')[0] ?? '').trim());
      });
    });
  }

  private async readDocs(projectDirectory: string, file?: string): Promise<CallToolResult> {
    const packages = await ProjectUtility.findInstalledPackages(projectDirectory);
    const documented = packages.filter((installed) =>
      existsSync(join(installed.directory, 'dist', 'docs', 'index.md')),
    );
    if (documented.length === 0) {
      return this.answer(
        `No installed @quadnix package in "${projectDirectory}" ships its docs. Install the project's ` +
          'dependencies, or upgrade @quadnix/octo-build to a version that ships them.',
        true,
      );
    }

    // Answer with every index.
    if (!file) {
      const indexes = await Promise.all(
        documented.map(async (installed) => {
          const index = await readFile(join(installed.directory, 'dist', 'docs', 'index.md'), 'utf8');
          return index.replaceAll(/^- `([^`]+)`/gm, (_, path: string) => `- \`${installed.name}/${path}\``);
        }),
      );
      return this.answer(indexes.join('\n'));
    }

    // Answer with one file, which must sit in a package's docs.
    const installed = documented.find((candidate) => file.startsWith(`${candidate.name}/`));
    const docsDirectory = installed ? join(installed.directory, 'dist', 'docs') : undefined;
    const path = installed ? resolve(docsDirectory!, file.slice(installed.name.length + 1)) : undefined;
    if (!path || relative(docsDirectory!, path).startsWith('..') || !existsSync(path)) {
      return this.answer(`No such file "${file}"! Name a file as the index names it.`, true);
    }
    return this.answer(await readFile(path, 'utf8'));
  }

  private async runOcto(input: {
    arguments: string[];
    command: (typeof OctoMcpServer.OCTO_COMMANDS)[number];
    destroyConfirmedByUser?: boolean;
    projectDirectory: string;
  }): Promise<CallToolResult> {
    const packages = await ProjectUtility.findInstalledPackages(input.projectDirectory);
    const cli = packages.find((installed) => installed.name === '@quadnix/octo-build');
    if (!cli) {
      return this.answer(`@quadnix/octo-build is not installed in "${input.projectDirectory}"!`, true);
    }
    const stateProvider = await ProjectUtility.readStateProvider(input.projectDirectory);
    if (!stateProvider) {
      return this.answer(`No octo.yaml in "${input.projectDirectory}"!`, true);
    }

    // Ask the user before a destroy, where the client can ask them.
    if (input.arguments.includes('--allowDestroy')) {
      const capabilities = this.server.server.getClientCapabilities()?.elicitation;
      if (capabilities && (capabilities.form || !capabilities.url)) {
        const result = await this.server.server.elicitInput({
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
          return this.answer('The user did not allow the deletions, so nothing ran.', true);
        }
      } else if (!input.destroyConfirmedByUser) {
        return this.answer(
          'Refusing --allowDestroy: show the user every DELETE and REPLACE the validate report lists, ask them, ' +
            'and call again with destroyConfirmedByUser only once they agreed.',
          true,
        );
      }
    }

    // Sign the CLI in, where the definition reads the session from `env`.
    const environment = { ...process.env };
    if (stateProvider.type === 'RemoteStateProvider' && stateProvider.sessionEnvironmentKey) {
      const credential = await CredentialUtility.read(stateProvider.environment);
      if (!credential) {
        return this.answer(`Not signed in to Octo (${stateProvider.environment})! Call \`sign_in\` first.`, true);
      }
      environment[`OCTO_ENV_${stateProvider.sessionEnvironmentKey}`] = credential.session;
    }

    // Run the command, keeping the end of what it printed.
    const { exitCode, output } = await new Promise<{ exitCode: number | null; output: string }>((resolveRun) => {
      const child = spawn(
        process.execPath,
        [join(cli.directory, 'dist', 'index.js'), input.command, ...input.arguments],
        { cwd: resolve(input.projectDirectory), env: environment, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      let printed = '';
      const keep = (chunk: Buffer): void => {
        printed = (printed + chunk.toString()).slice(-OctoMcpServer.OUTPUT_CHARACTER_LIMIT);
      };
      child.stdout.on('data', keep);
      child.stderr.on('data', keep);
      child.on('error', (error) => resolveRun({ exitCode: null, output: error.message }));
      child.on('close', (code) => resolveRun({ exitCode: code, output: printed }));
    });

    const failed = exitCode !== 0;
    return this.answer(
      `octo ${[input.command, ...input.arguments].join(' ')} exited with ${exitCode}.\n\n${output}` +
        (failed ? '\n\nCall `explain_last_run` for what the journal recorded.' : ''),
      failed,
    );
  }

  private async showGraph(projectDirectory: string): Promise<CallToolResult> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (stateProvider?.type !== 'RemoteStateProvider') {
      return this.answer('The graph is shown by the Octo web app, which reads remote state only.', true);
    }
    const credential = await CredentialUtility.read(stateProvider.environment);
    if (!credential) {
      return this.answer(`Not signed in to Octo (${stateProvider.environment})! Call \`sign_in\` first.`, true);
    }

    // Find the newest sealed state.
    const client = BackendUtility.createStateManagementServiceClient(stateProvider.environment);
    const response = await client.getStates(
      stateProvider.organizationId,
      stateProvider.appId,
      undefined,
      1,
      StatePhase.Commit,
      { headers: { 'x-session-id': credential.session } },
    );
    if (!BackendUtility.isSuccess(response)) {
      return this.answer(`Cannot read the app's states: ${BackendUtility.readErrorMessage(response)}`, true);
    }
    const [state] = response.data.states;
    if (!state) {
      return this.answer('The app has no sealed state yet, so there is no graph to show.', true);
    }

    // Open its graph page.
    const url =
      `${BackendUtility.WEB_APP_URLS[stateProvider.environment]}organizations/${stateProvider.organizationId}` +
      `/apps/${stateProvider.appId}/states/${state.commitId}/graph`;
    this.openInBrowser(url);
    return this.answer(`Opened the graph of commit ${state.commitId} in the browser: ${url}`);
  }

  private async signIn(environment: Environment): Promise<CallToolResult> {
    const credential = await CredentialUtility.read(environment);
    if (credential) {
      return this.answer(
        `Already signed in to Octo (${environment}) as the token "${credential.botName}", until ` +
          `${this.formatInstant(credential.expiresAt)}. Call \`sign_out\` first to sign in as another.`,
      );
    }

    // Ask for a bot session.
    const client = BackendUtility.createAccountServiceClient(environment);
    const response = await client.createBotSessionRequest();
    if (!BackendUtility.isSuccess(response)) {
      return this.answer(`Cannot start signing in: ${BackendUtility.readErrorMessage(response)}`, true);
    }
    const { claimSecret, expiresAt, requestCode } = response.data;
    this.pendingSignIn = { claimSecret, environment, expiresAt, requestCode };

    // Send the user to the page that approves it.
    const url = `${BackendUtility.WEB_APP_URLS[environment]}agent?code=${requestCode}`;
    const message = `Approve the code ${requestCode} in Octo, with one of your Personal Access Tokens.`;
    if (this.server.server.getClientCapabilities()?.elicitation?.url) {
      await this.server.server.elicitInput({ elicitationId: randomUUID(), message, mode: 'url', url });
    } else {
      this.openInBrowser(url);
    }
    return this.answer(
      `Tell the user: open ${url}, sign in, choose a token, and approve the code ${requestCode}. The code ` +
        `expires at ${this.formatInstant(expiresAt)}. Call \`finish_sign_in\` once they say they approved it.`,
    );
  }

  private async signOut(environment: Environment): Promise<CallToolResult> {
    await CredentialUtility.remove(environment);
    return this.answer(`Signed out of Octo (${environment}) on this machine.`);
  }

  private async status(projectDirectory: string): Promise<CallToolResult> {
    const lines: string[] = [];

    // Name what octo the project runs.
    const packages = await ProjectUtility.findInstalledPackages(projectDirectory);
    lines.push(
      packages.length > 0
        ? `Installed: ${packages.map((installed) => `${installed.name}@${installed.version}`).join(', ')}.`
        : "No @quadnix package is installed. Install the project's dependencies first.",
    );
    lines.push(`Node ${process.version}.`);
    for (const [binary, versionArgument] of [
      ['terraform', '-version'],
      ['terragrunt', '--version'],
    ]) {
      lines.push(`${binary}: ${await this.readBinaryVersion(binary, versionArgument)}`);
    }

    // Name where its state is kept, and whether this machine can reach it.
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      lines.push(`No octo.yaml in "${projectDirectory}".`);
    } else if (stateProvider.type === 'LocalStateProvider') {
      lines.push(`State is local, in "${stateProvider.statePath}". Octo sign-in is not needed.`);
    } else {
      const credential = await CredentialUtility.read(stateProvider.environment);
      lines.push(
        `State is remote (${stateProvider.environment}), for app "${stateProvider.appId}" of organization ` +
          `"${stateProvider.organizationId}", with a working copy in "${stateProvider.statePath}".`,
        credential
          ? `Signed in as the token "${credential.botName}", until ${this.formatInstant(credential.expiresAt)}.`
          : 'Not signed in. Call `sign_in`.',
      );
      if (!stateProvider.sessionEnvironmentKey) {
        lines.push(
          'octo.yaml writes sessionId itself rather than reading it from `env`, so `run_octo` cannot sign it in.',
        );
      }
      lines.push(await this.describeLock(stateProvider));
    }

    return this.answer(lines.join('\n'));
  }
}
