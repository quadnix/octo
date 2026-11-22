import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalStateProvider } from '@quadnix/octo';
import { JournalEventListener } from '@quadnix/octo-event-listeners/journal';
import type { JournalFile, JournalHeader, TerraformLogFile } from '@quadnix/octo-event-listeners/types';

/**
 * Reads the journal a project's commands leave in its state directory and its archives.
 */
export class JournalUtility {
  /**
   * Whether `directory` holds the journal of the command `commandId`, by its files' names alone.
   */
  static async holdsCommand(directory: string, commandId: string): Promise<boolean> {
    const files = existsSync(directory) ? await readdir(directory) : [];
    return files.some((file) => JournalEventListener.readJournalFileName(file)?.commandId === commandId);
  }

  /**
   * Every journal in `directory`, each with its terraform log when it has one.
   */
  static async readJournals(directory: string): Promise<{ journal: JournalFile; terraformLog?: TerraformLogFile }[]> {
    if (!existsSync(directory)) {
      return [];
    }

    const files = await readdir(directory);
    const journals: { journal: JournalFile; terraformLog?: TerraformLogFile }[] = [];
    for (const file of files) {
      const command = JournalEventListener.readJournalFileName(file);
      if (!command) {
        continue;
      }
      const journal = JSON.parse(await readFile(join(directory, file), 'utf8')) as JournalFile;
      const terraformLogFile = JournalEventListener.fileNameOf(command, 'terraform log');
      const terraformLog = files.includes(terraformLogFile)
        ? (JSON.parse(await readFile(join(directory, terraformLogFile), 'utf8')) as TerraformLogFile)
        : undefined;
      journals.push({ journal, terraformLog });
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
      const [newest] = (await this.readJournals(directory)).sort((a, b) => b.journal.startedAt - a.journal.startedAt);
      if (newest) {
        const { entries: _entries, ...header } = newest.journal;
        return header;
      }
    }
    return undefined;
  }
}
