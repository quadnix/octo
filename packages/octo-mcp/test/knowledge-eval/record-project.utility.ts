import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalStateProvider } from '@quadnix/octo';
import { JournalUtility } from '../../src/utilities/journal/journal.utility.js';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';
import type { RecordedProjectAddress } from './knowledge-question.type.js';

const EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));

/**
 * Records the project the knowledge eval's project questions and some journeys run in, before a run that uses it:
 * `history/` played on LocalStack with the project's own code, two commits, a validate that would lose data and a
 * generate that fails, its definition, rules file and state written into `project/`, which git ignores.
 */
export class RecordProjectUtility {
  static readonly HISTORY_DIRECTORY = join(EVAL_DIRECTORY, 'history');

  static readonly LOCALSTACK_CONTAINER = 'octo-journey-localstack';

  static readonly LOCALSTACK_IMAGE = 'localstack/localstack:4.5.0';

  /**
   * The host port the LocalStack listens on, apart from the 4566 another LocalStack may hold.
   */
  static readonly LOCALSTACK_PORT = 4577;

  /**
   * The project: its own code, committed, and what `record()` writes beside it.
   */
  static readonly PROJECT_DIRECTORY = join(EVAL_DIRECTORY, 'project');

  /**
   * What the history leaves in the project.
   */
  static readonly RECORDED_PATHS = ['octo.yaml', 'rules.yaml', 'state'];

  /**
   * Each stage of the history: the definition it plays, its commands, and whether they succeed.
   */
  static readonly STAGES: [string, string[][], boolean][] = [
    ['octo.1.yaml', [['lock'], ['generate'], ['validate'], ['apply', '--autoApprove'], ['commit']], true],
    ['octo.2.yaml', [['lock'], ['generate'], ['validate'], ['apply', '--autoApprove'], ['commit']], true],
    ['octo.3.yaml', [['lock'], ['generate'], ['validate'], ['unlock']], true],
    ['octo.4.yaml', [['generate']], false],
  ];

  /**
   * The address of each recorded thing a question names, in the project as `record()` last left it.
   *
   * @throws {Error} When the project is not recorded, or its recording lacks one of them.
   */
  static async addresses(): Promise<{ [key in RecordedProjectAddress]: string }> {
    const stateDirectory = join(this.PROJECT_DIRECTORY, 'state');
    const archives = await new LocalStateProvider(stateDirectory).listArchives();
    if (archives.length === 0) {
      throw new Error('The knowledge-eval project is not recorded!');
    }

    // The commands of the run in progress, then of each archive, newest first.
    const commandsOf = async (directory: string): Promise<{ command: string; commandId: string }[]> =>
      (await JournalUtility.readJournals(directory)).map(({ command, commandId }) => ({ command, commandId }));
    const archived = await Promise.all(archives.map(({ directoryPath }) => commandsOf(directoryPath)));
    const inProgress = await commandsOf(stateDirectory);

    // Find each one.
    const find = (commands: { command: string; commandId: string }[], command: string): string => {
      const found = commands.find((candidate) => candidate.command === command);
      if (!found) {
        throw new Error(`The knowledge-eval project's recording has no ${command}!`);
      }
      return `run:${found.commandId}`;
    };
    return {
      failedGenerate: find(inProgress, 'generate'),
      firstGraph: `graph:${archives[archives.length - 1].commitId}`,
      newestApply: find(archived.flat(), 'apply'),
      newestGraph: `graph:${archives[0].commitId}`,
      newestValidate: find(archived[0], 'validate'),
    };
  }

  /**
   * Plays the history with today's octo from this repository and writes what it leaves into the project, replacing
   * the last recording. Docker must run; it takes about a minute.
   *
   * @throws {Error} When a stage's command ends otherwise than the stage expects.
   */
  static async record(): Promise<void> {
    // Play the history in a folder outside the repository, with the project's own code built.
    const workDirectory = mkdtempSync(join(tmpdir(), 'octo-journey-knowledge-eval-'));
    cpSync(this.HISTORY_DIRECTORY, workDirectory, { recursive: true });
    for (const path of ['src', 'tsconfig.json']) {
      cpSync(join(this.PROJECT_DIRECTORY, path), join(workDirectory, path), { recursive: true });
    }
    writeFileSync(join(workDirectory, 'package.json'), JSON.stringify({ private: true, type: 'module' }, null, 2));
    JourneyDirectoryUtility.linkRepositoryPackages(workDirectory);
    JourneyDirectoryUtility.buildProject(workDirectory);

    await this.startLocalstack();
    try {
      let lockId = '';
      for (const [definition, commands, succeeds] of this.STAGES) {
        cpSync(join(workDirectory, definition), join(workDirectory, 'octo.yaml'));
        for (const args of commands) {
          const { exitCode, stderr, stdout } = await JourneyDirectoryUtility.runOcto(workDirectory, [
            ...args,
            ...(args[0] === 'unlock' ? ['--lockId', lockId] : []),
          ]);
          if ((exitCode === 0) !== succeeds) {
            throw new Error(`octo ${args[0]} of ${definition} ended ${exitCode}!\n${(stdout + stderr).slice(-2000)}`);
          }
          // `lock` prints the lock's id on stdout, for `unlock`.
          if (args[0] === 'lock') {
            lockId = stdout.trim();
          }
        }
      }
    } finally {
      this.stopLocalstack();
    }

    // Keep the project as the history left it.
    for (const path of this.RECORDED_PATHS) {
      rmSync(join(this.PROJECT_DIRECTORY, path), { force: true, recursive: true });
      cpSync(join(workDirectory, path), join(this.PROJECT_DIRECTORY, path), { recursive: true });
    }
    rmSync(workDirectory, { force: true, recursive: true });
  }

  /**
   * Starts the LocalStack, and waits until S3 answers.
   */
  private static async startLocalstack(): Promise<void> {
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
  private static stopLocalstack(): void {
    try {
      execFileSync('docker', ['rm', '--force', this.LOCALSTACK_CONTAINER], { stdio: 'ignore' });
    } catch {
      // Not running.
    }
  }
}
