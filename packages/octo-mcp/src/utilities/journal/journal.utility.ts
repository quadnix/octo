import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalStateProvider } from '@quadnix/octo';
import { JournalEventListener } from '@quadnix/octo-event-listeners/journal';
import type { JournalFile, JournalHeader } from '@quadnix/octo-event-listeners/types';

/**
 * Reads the journal a project's commands leave in its state directory and its archives.
 */
export class JournalUtility {
  /**
   * The journal and the Terraform log of `command` that exist on disk, as paths: in `stateDirectory`, else in its
   * newest archive.
   */
  static async findCommandFiles(
    stateDirectory: string,
    command: Pick<JournalHeader, 'command' | 'commandId'>,
  ): Promise<string[]> {
    const [newestArchive] = await new LocalStateProvider(stateDirectory).listArchives();
    for (const directory of [stateDirectory, newestArchive?.directoryPath].filter((path): path is string => !!path)) {
      const files = (['journal', 'terraform log'] as const)
        .map((file) => join(directory, JournalEventListener.fileNameOf(command, file)))
        .filter((path) => existsSync(path));
      if (files.length > 0) {
        return files;
      }
    }
    return [];
  }

  /**
   * Whether `directory` holds the journal of the command `commandId`, by its files' names alone.
   */
  static async holdsCommand(directory: string, commandId: string): Promise<boolean> {
    const files = existsSync(directory) ? await readdir(directory) : [];
    return files.some((file) => JournalEventListener.readJournalFileName(file)?.commandId === commandId);
  }

  /**
   * Every journal in `directory`.
   */
  static async readJournals(directory: string): Promise<JournalFile[]> {
    if (!existsSync(directory)) {
      return [];
    }

    const journals: JournalFile[] = [];
    for (const file of await readdir(directory)) {
      if (JournalEventListener.readJournalFileName(file)) {
        journals.push(JSON.parse(await readFile(join(directory, file), 'utf8')) as JournalFile);
      }
    }
    return journals;
  }

  /**
   * The header of the newest command, by when it started: of the run in progress, else of the newest archive its
   * state provider lists. `undefined` when neither holds a journal.
   */
  static async readLastCommand(stateDirectory: string): Promise<JournalHeader | undefined> {
    const [newestArchive] = await new LocalStateProvider(stateDirectory).listArchives();
    for (const directory of [stateDirectory, newestArchive?.directoryPath].filter((path): path is string => !!path)) {
      const [newest] = (await this.readJournals(directory)).sort((a, b) => b.startedAt - a.startedAt);
      if (newest) {
        const { entries: _entries, ...header } = newest;
        return header;
      }
    }
    return undefined;
  }
}
