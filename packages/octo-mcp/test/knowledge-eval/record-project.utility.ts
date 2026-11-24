import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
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
    JourneyDirectoryUtility.linkRepositoryPackages(workDirectory);
    return workDirectory;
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
        const { services } = (await response.json()) as { services: { s3?: string } };
        if (services.s3 === 'available' || services.s3 === 'running') {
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
