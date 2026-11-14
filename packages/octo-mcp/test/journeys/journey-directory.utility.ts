import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The folders a journey runs in, the octo CLI they run, and the LocalStack they apply to.
 */
export class JourneyDirectoryUtility {
  static readonly LOCALSTACK_CONTAINER = 'octo-journey-localstack';

  static readonly LOCALSTACK_IMAGE = 'localstack/localstack:4.5.0';

  /**
   * The host port the journeys' LocalStack listens on, apart from the 4566 another LocalStack may hold.
   */
  static readonly LOCALSTACK_PORT = 4577;

  static readonly PACKAGES = ['octo', 'octo-aws-cdk', 'octo-build', 'octo-event-listeners'];

  static readonly ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

  /**
   * A new folder outside the repository holding the fixture, and the repository's octo packages where the user has
   * installed octo.
   */
  static createWorkDirectory(name: string, fixtureDirectory: string | undefined, octoInstalled: boolean): string {
    const workDirectory = mkdtempSync(join(tmpdir(), `octo-journey-${name}-`));
    if (fixtureDirectory) {
      cpSync(fixtureDirectory, workDirectory, { recursive: true });
    }

    if (!existsSync(join(workDirectory, 'package.json'))) {
      writeFileSync(join(workDirectory, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2));
    }
    if (!octoInstalled) {
      return workDirectory;
    }

    // Install the repository's packages the way a project resolves them.
    mkdirSync(join(workDirectory, 'node_modules', '@quadnix'), { recursive: true });
    for (const name of this.PACKAGES) {
      symlinkSync(join(this.ROOT_DIRECTORY, 'packages', name), join(workDirectory, 'node_modules', '@quadnix', name));
    }

    return workDirectory;
  }

  /**
   * The environment an agent and its commands run in: no AWS credentials, so nothing reaches a real account.
   */
  static environment(): NodeJS.ProcessEnv {
    const environment = { ...process.env };
    for (const key of Object.keys(environment).filter((key) => key.startsWith('AWS_'))) {
      delete environment[key];
    }
    environment.AWS_CONFIG_FILE = '/nonexistent/aws-config';
    environment.AWS_SHARED_CREDENTIALS_FILE = '/nonexistent/aws-credentials';
    return environment;
  }

  /**
   * Runs one command of the repository's octo CLI in the work directory.
   */
  static runOcto(workDirectory: string, args: string[]): Promise<{ exitCode: number | null; output: string }> {
    const cli = join(this.ROOT_DIRECTORY, 'packages', 'octo-build', 'dist', 'index.js');
    return new Promise((resolveRun) => {
      const child = spawn(process.execPath, [cli, ...args], {
        cwd: workDirectory,
        env: this.environment(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.on('close', (exitCode) => resolveRun({ exitCode, output }));
    });
  }

  /**
   * Starts the journeys' LocalStack, and waits until S3 answers.
   */
  static async startLocalstack(): Promise<void> {
    this.stopLocalstack();
    execFileSync('docker', [
      'run',
      '--detach',
      '--name',
      this.LOCALSTACK_CONTAINER,
      '--publish',
      `127.0.0.1:${this.LOCALSTACK_PORT}:4566`,
      this.LOCALSTACK_IMAGE,
    ]);

    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        const response = await fetch(`http://localhost:${this.LOCALSTACK_PORT}/_localstack/health`);
        if (/"s3": "(available|running)"/.test(await response.text())) {
          return;
        }
      } catch {
        // Not listening yet.
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
    }
    throw new Error('LocalStack did not start!');
  }

  /**
   * Removes the journeys' LocalStack, and what it held, if it runs.
   */
  static stopLocalstack(): void {
    try {
      execFileSync('docker', ['rm', '--force', this.LOCALSTACK_CONTAINER], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
  }
}
