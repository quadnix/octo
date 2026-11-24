import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';

/**
 * What `record-project.ts` plays the history with: a work directory with the repository's octo installed, the octo
 * CLI, and a LocalStack to apply to.
 */
export class RecordProjectUtility {
  static readonly LOCALSTACK_CONTAINER = 'octo-journey-localstack';

  static readonly LOCALSTACK_IMAGE = 'localstack/localstack:4.5.0';

  /**
   * The host port the LocalStack listens on, apart from the 4566 another LocalStack may hold.
   */
  static readonly LOCALSTACK_PORT = 4577;

  /**
   * A new folder outside the repository holding `fixtureDirectory`, and the repository's octo packages.
   */
  static createWorkDirectory(fixtureDirectory: string): string {
    const workDirectory = mkdtempSync(join(tmpdir(), 'octo-journey-knowledge-eval-'));
    cpSync(fixtureDirectory, workDirectory, { recursive: true });
    writeFileSync(join(workDirectory, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2));
    mkdirSync(join(workDirectory, 'node_modules', '@quadnix'), { recursive: true });
    for (const name of JourneyDirectoryUtility.PACKAGES) {
      symlinkSync(
        join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', name),
        join(workDirectory, 'node_modules', '@quadnix', name),
      );
    }
    return workDirectory;
  }

  /**
   * Runs one command of the repository's octo CLI in the work directory.
   */
  static runOcto(workDirectory: string, args: string[]): Promise<{ exitCode: number | null; output: string }> {
    const cli = join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', 'octo-build', 'dist', 'index.js');
    return new Promise((resolveRun) => {
      const child = spawn(process.execPath, [cli, ...args], {
        cwd: workDirectory,
        env: JourneyDirectoryUtility.environment(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.on('close', (exitCode) => resolveRun({ exitCode, output }));
    });
  }

  /**
   * Starts the LocalStack, and waits until S3 answers.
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
   * Removes the LocalStack, and what it held, if it runs.
   */
  static stopLocalstack(): void {
    try {
      execFileSync('docker', ['rm', '--force', this.LOCALSTACK_CONTAINER], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
  }
}
