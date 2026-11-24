import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// eslint-disable-next-line spellcheck/spell-checker
import { promisify } from 'node:util';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, type OctoToolContext, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

// eslint-disable-next-line spellcheck/spell-checker
const execFileAsync = promisify(execFile);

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
    // Say first where octo cannot run.
    const lines =
      process.platform === 'win32'
        ? ['Octo does not run on Windows. Ask the user to run it inside WSL, where it runs as on Linux.']
        : [];

    lines.push(
      ...(await this.describePackages(projectDirectory)),
      ...(await this.describeTools(projectDirectory)),
      ...(await this.describeState(projectDirectory)),
    );
    return AnswerUtility.success(lines.join('\n'));
  }

  /**
   * Which octo the project runs: its installed packages, those at another version than the server, and where this
   * server is installed.
   */
  private async describePackages(projectDirectory: string): Promise<string[]> {
    const packages = await ProjectUtility.findInstalledPackages(projectDirectory);
    const lines = [
      packages.length > 0
        ? `Installed: ${packages.map((installed) => `${installed.name}@${installed.version}`).join(', ')}.`
        : "No @quadnix package is installed. Install the project's dependencies first.",
    ];

    // Name each package the project depends on at another version than the server, older or newer.
    const dependencyNames = await ProjectUtility.readDependencyNames(projectDirectory);
    const compared = packages
      .filter(({ name }) => dependencyNames.includes(name))
      .map(({ name, version }) => ({
        difference: version.localeCompare(this.context.version, 'en', { numeric: true }),
        label: `${name}@${version}`,
      }));
    const older = compared.filter(({ difference }) => difference < 0).map(({ label }) => label);
    const newer = compared.filter(({ difference }) => difference > 0).map(({ label }) => label);
    if (older.length + newer.length > 0) {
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
    return lines;
  }

  /**
   * Where the project's state is kept, and whether this machine can reach it.
   */
  private async describeState(projectDirectory: string): Promise<string[]> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return [`No octo.yaml in "${projectDirectory}".`];
    }
    if (stateProvider.type === 'TestStateProvider') {
      return ['State is kept in memory by TestStateProvider, so none is on disk. Octo sign-in is not needed.'];
    }
    if (stateProvider.type === 'LocalStateProvider') {
      return [`State is local, in "${stateProvider.statePath}". Octo sign-in is not needed.`];
    }

    const credential = await CredentialUtility.read(stateProvider.environment);
    const store = await CredentialUtility.findStore(stateProvider.environment);
    const lines = [
      `State is remote (${stateProvider.environment}), for app "${stateProvider.appId}" of organization ` +
        `"${stateProvider.organizationId}", with a working copy in "${stateProvider.statePath}".`,
      credential
        ? `Signed in as the token "${credential.botName}", until ${AnswerUtility.formatInstant(credential.expiresAt)}.`
        : 'Not signed in. Call `sign_in`.',
      store
        ? `The session for "${stateProvider.environment}" is kept in the ${store}.`
        : `No session for "${stateProvider.environment}" is kept in the OS key chain or the credentials file.`,
    ];
    if (!stateProvider.sessionEnvironmentVariable) {
      lines.push(
        'octo.yaml writes sessionId itself rather than reading it from `env`, so `run_octo` cannot sign it in.',
      );
    }
    lines.push(await BackendUtility.describeLock(stateProvider));
    return lines;
  }

  /**
   * The versions of Node, Terraform and Terragrunt, and the AWS identity the project's credentials resolve to.
   */
  private async describeTools(projectDirectory: string): Promise<string[]> {
    const terraformVersion = await this.readBinaryVersion('terraform', '-version');
    const terragruntVersion = await this.readBinaryVersion('terragrunt', '--version');
    return [
      `Node ${process.version}.`,
      `terraform: ${terraformVersion}`,
      `terragrunt: ${terragruntVersion}`,
      `AWS: ${await this.readAwsIdentity(projectDirectory)}`,
    ];
  }

  /**
   * The account and ARN `aws sts get-caller-identity` answers with, or why it could not.
   */
  private async readAwsIdentity(projectDirectory: string): Promise<string> {
    try {
      const { stdout } = await execFileAsync('aws', ['sts', 'get-caller-identity', '--output', 'json'], {
        cwd: projectDirectory,
        timeout: 15_000,
      });
      const { Account, Arn } = JSON.parse(stdout) as { Account: string; Arn: string };
      return `account ${Account}, as ${Arn}`;
    } catch (error) {
      const { code, message, stderr } = error as NodeJS.ErrnoException & { stderr?: string };
      const reason = code === 'ENOENT' ? 'the aws CLI is not on PATH' : '';
      return `no credentials: ${reason || stderr?.trim().split('\n').pop() || message}`;
    }
  }

  /**
   * The first line `binary` prints of its version, or that it is not on `PATH`.
   */
  private async readBinaryVersion(binary: string, versionArgument: string): Promise<string> {
    try {
      const { stdout } = await execFileAsync(binary, [versionArgument], { timeout: 10_000 });
      return (stdout.split('\n')[0] ?? '').trim();
    } catch {
      return 'not found on PATH';
    }
  }
}
