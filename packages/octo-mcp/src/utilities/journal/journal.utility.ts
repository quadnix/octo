import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { JournalFile, TerraformLogFile } from '@quadnix/octo-event-listeners/types';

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
  /**
   * The last lines Terraform and Terragrunt wrote to stderr, where the command ran them.
   */
  terraformErrors: string[];
};

/**
 * Reads the journal a project's commands leave in its state directory, archived or not.
 */
export class JournalUtility {
  static readonly JOURNAL_FILE_PATTERN = /^journal\.(\d+-[0-9a-f]{8})\.([a-z-]+)\.json$/;

  static readonly TERRAFORM_ERROR_LINE_LIMIT = 40;

  /**
   * The newest command's summary, or `undefined` when the state directory holds no journal.
   */
  static async readLastCommand(stateDirectory: string): Promise<CommandSummary | undefined> {
    // Find the newest journal, in the directory or in any archive of it.
    const directories = [stateDirectory];
    const archivesDirectory = join(stateDirectory, 'archives');
    if (existsSync(archivesDirectory)) {
      for (const archive of await readdir(archivesDirectory)) {
        directories.push(join(archivesDirectory, archive));
      }
    }
    let newest: { commandId: string; directory: string; file: string } | undefined;
    for (const directory of directories.filter((path) => existsSync(path))) {
      for (const file of await readdir(directory)) {
        const commandId = file.match(this.JOURNAL_FILE_PATTERN)?.[1];
        if (commandId && (!newest || commandId > newest.commandId)) {
          newest = { commandId, directory, file };
        }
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

    // Read the end of what Terraform wrote to stderr.
    const terraformLogPath = join(newest.directory, newest.file.replace(/\.json$/, '.terraform.json'));
    const terraformErrors: string[] = [];
    if (existsSync(terraformLogPath)) {
      const terraformLog = JSON.parse(await readFile(terraformLogPath, 'utf8')) as TerraformLogFile;
      for (const record of terraformLog.outputs) {
        if (record.type === 'output' && record.stream === 'stderr') {
          terraformErrors.push(...record.text.split('\n').filter((line) => line.trim() !== ''));
        }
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
      terraformErrors: terraformErrors.slice(-this.TERRAFORM_ERROR_LINE_LIMIT),
    };
  }
}
