import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalStateProvider } from '@quadnix/octo';
import type { JournalFile } from '@quadnix/octo-event-listeners/types';

/**
 * What the newest command of a project did, read from its journal.
 */
export type CommandSummary = {
  command: string;
  commandId: string;
  /**
   * The message of the error the command failed with, and of every mode that failed under it.
   */
  errors: string[];
  nextStep?: string;
  octoVersion?: string;
  outcome: 'failed' | 'running or killed' | 'succeeded';
  startedAt: number;
};

/**
 * Reads the journal a project's commands leave in its state directory, archived or not.
 */
export class JournalUtility {
  static readonly JOURNAL_FILE_PATTERN = /^journal\.(\d+-[0-9a-f]{8})\.([a-z-]+)\.json$/;

  /**
   * The newest command's summary, or `undefined` when the state directory holds no journal: the newest of the run in
   * progress, else of the newest archive its state provider lists.
   */
  static async readLastCommand(stateDirectory: string): Promise<CommandSummary | undefined> {
    // Find the newest journal of the run in progress, else of the newest archive.
    const [newestArchive] = await new LocalStateProvider(stateDirectory).listArchives();
    let newest: { commandId: string; directory: string; file: string } | undefined;
    for (const directory of [stateDirectory, newestArchive?.directoryPath].filter((path): path is string => !!path)) {
      for (const file of existsSync(directory) ? await readdir(directory) : []) {
        const commandId = file.match(this.JOURNAL_FILE_PATTERN)?.[1];
        if (commandId && (!newest || commandId > newest.commandId)) {
          newest = { commandId, directory, file };
        }
      }
      if (newest) {
        break;
      }
    }
    if (!newest) {
      return undefined;
    }
    const journal = JSON.parse(await readFile(join(newest.directory, newest.file), 'utf8')) as JournalFile;

    // Read how the command ended.
    const errors: string[] = [];
    let nextStep: string | undefined;
    let outcome: CommandSummary['outcome'] = 'running or killed';
    for (const entry of journal.entries) {
      if (entry.type === 'CommandFinishedEvent') {
        outcome = 'succeeded';
      } else if (entry.type === 'CommandFailedEvent') {
        outcome = 'failed';
        errors.push(entry.payload.error.message);
        nextStep = entry.payload.nextStep;
      } else if (entry.type === 'ModeFailedEvent' && !errors.includes(entry.payload.error.message)) {
        errors.push(entry.payload.error.message);
      }
    }

    return {
      command: journal.command,
      commandId: journal.commandId,
      errors,
      nextStep,
      octoVersion: journal.octoVersion,
      outcome,
      startedAt: journal.startedAt,
    };
  }
}
