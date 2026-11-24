import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, type OctoToolContext, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

const INPUT = { projectDirectory: TOOL_INPUTS.projectDirectory };

/**
 * `status`: what octo a project runs, where its state is, and whether this machine can reach it.
 */
export class StatusTool implements IOctoTool<typeof INPUT> {
  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
    readOnlyHint: true,
  };

  readonly description =
    'What octo a project runs: its installed @quadnix packages, Node, Terraform and Terragrunt, the AWS ' +
    'identity its credentials resolve to, its state provider, whether you are signed in to it, and who holds ' +
    'its lock.';

  readonly inputSchema = INPUT;

  readonly name = 'status';

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle({ projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const lines: string[] = [];

    // Say first where octo cannot run.
    if (process.platform === 'win32') {
      lines.push('Octo does not run on Windows. Ask the user to run it inside WSL, where it runs as on Linux.');
    }

    // Name what octo the project runs.
    const packages = await ProjectUtility.findInstalledPackages(projectDirectory);
    lines.push(
      packages.length > 0
        ? `Installed: ${packages.map((installed) => `${installed.name}@${installed.version}`).join(', ')}.`
        : "No @quadnix package is installed. Install the project's dependencies first.",
    );

    // Name each package the project depends on at another version than the server, older or newer.
    const dependencyNames = await ProjectUtility.readDependencyNames(projectDirectory);
    const [older, newer] = [-1, 1].map((direction) =>
      packages
        .filter(({ name }) => dependencyNames.includes(name))
        .filter(
          ({ version }) =>
            Math.sign(version.localeCompare(this.context.version, 'en', { numeric: true })) === direction,
        )
        .map(({ name, version }) => `${name}@${version}`),
    );
    const versionMismatch = older.length + newer.length > 0;
    if (versionMismatch) {
      lines.push(`This server and its docs are at ${this.context.version}.`);
    }
    if (older.length > 0) {
      lines.push(`Older than the server in the project: ${older.join(', ')}.`);
    }
    if (newer.length > 0) {
      lines.push(`Newer than the server in the project: ${newer.join(', ')}.`);
    }

    // Name where this server is installed, and whether the project lists it.
    const serverDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const serverRange = await ProjectUtility.readDependencyRange(projectDirectory, '@quadnix/octo-mcp');
    lines.push(
      `This server is installed in "${serverDirectory}".`,
      serverRange
        ? `The project lists @quadnix/octo-mcp at ${serverRange}.`
        : 'The project does not list @quadnix/octo-mcp among its dependencies.',
    );
    const terraformVersion = await this.readBinaryVersion('terraform', '-version');
    const terragruntVersion = await this.readBinaryVersion('terragrunt', '--version');
    lines.push(`Node ${process.version}.`, `terraform: ${terraformVersion}`, `terragrunt: ${terragruntVersion}`);

    // Name who AWS credentials resolve to, in the project's directory and environment.
    const awsIdentity = await this.readAwsIdentity(projectDirectory);
    lines.push(`AWS: ${awsIdentity}`);

    // Name where its state is kept, and whether this machine can reach it.
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      lines.push(`No octo.yaml in "${projectDirectory}".`);
    } else if (stateProvider.type === 'TestStateProvider') {
      lines.push('State is kept in memory by TestStateProvider, so none is on disk. Octo sign-in is not needed.');
    } else if (stateProvider.type === 'LocalStateProvider') {
      lines.push(`State is local, in "${stateProvider.statePath}". Octo sign-in is not needed.`);
    } else {
      const credential = await CredentialUtility.read(stateProvider.environment);
      const store = await CredentialUtility.findStore(stateProvider.environment);
      lines.push(
        `State is remote (${stateProvider.environment}), for app "${stateProvider.appId}" of organization ` +
          `"${stateProvider.organizationId}", with a working copy in "${stateProvider.statePath}".`,
        credential
          ? `Signed in as the token "${credential.botName}", until ${AnswerUtility.formatInstant(credential.expiresAt)}.`
          : 'Not signed in. Call `sign_in`.',
      );
      lines.push(
        store
          ? `The session for "${stateProvider.environment}" is kept in the ${store}.`
          : `No session for "${stateProvider.environment}" is kept in the OS key chain or the credentials file.`,
      );
      if (!stateProvider.sessionEnvironmentVariable) {
        lines.push(
          'octo.yaml writes sessionId itself rather than reading it from `env`, so `run_octo` cannot sign it in.',
        );
      }
      const lock = await BackendUtility.describeLock(stateProvider);
      lines.push(lock);
    }

    return AnswerUtility.success(lines.join('\n'));
  }

  /**
   * The account and ARN `aws sts get-caller-identity` answers with, or why it could not.
   */
  private readAwsIdentity(projectDirectory: string): Promise<string> {
    return new Promise((resolveIdentity) => {
      execFile(
        'aws',
        ['sts', 'get-caller-identity', '--output', 'json'],
        { cwd: projectDirectory, timeout: 15_000 },
        (error, stdout, stderr) => {
          if (error) {
            const reason = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'the aws CLI is not on PATH' : '';
            resolveIdentity(`no credentials: ${reason || stderr.trim().split('\n').pop() || error.message}`);
            return;
          }
          const { Account, Arn } = JSON.parse(stdout) as { Account: string; Arn: string };
          resolveIdentity(`account ${Account}, as ${Arn}`);
        },
      );
    });
  }

  /**
   * The first line `binary` prints of its version, or that it is not on `PATH`.
   */
  private readBinaryVersion(binary: string, versionArgument: string): Promise<string> {
    return new Promise((resolveVersion) => {
      execFile(binary, [versionArgument], { timeout: 10_000 }, (error, stdout) => {
        resolveVersion(error ? 'not found on PATH' : (stdout.split('\n')[0] ?? '').trim());
      });
    });
  }
}
