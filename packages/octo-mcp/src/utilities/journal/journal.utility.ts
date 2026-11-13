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
   * Everything Terraform and Terragrunt wrote, in order, cut into chunks; empty where the command ran neither.
   */
  terraformLogChunks: string[];
  /**
   * The chunk, from 1, most likely to hold the error: the first holding an `Error:` line, else the last.
   */
  terraformLogProbableChunk?: number;
};

/**
 * Reads the journal a project's commands leave in its state directory, archived or not.
 */
export class JournalUtility {
  static readonly JOURNAL_FILE_PATTERN = /^journal\.(\d+-[0-9a-f]{8})\.([a-z-]+)\.json$/;

  static readonly TERRAFORM_LOG_CHUNK_CHARACTER_LIMIT = 8_000;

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

    // Read what Terraform wrote, cut into chunks.
    const terraformLogPath = join(newest.directory, newest.file.replace(/\.json$/, '.terraform.json'));
    const terraformLogChunks = existsSync(terraformLogPath)
      ? this.chunkTerraformLog(JSON.parse(await readFile(terraformLogPath, 'utf8')) as TerraformLogFile)
      : [];
    const errorChunkIndex = terraformLogChunks.findIndex((chunk) => /^[\s│]*Error:/m.test(chunk));

    return {
      command: journal.command,
      commandId: journal.commandId,
      errors,
      nextStep,
      octoVersion: journal.octoVersion,
      outcome,
      startedAt: journal.startedAt,
      terraformLogChunks,
      terraformLogProbableChunk:
        terraformLogChunks.length === 0
          ? undefined
          : (errorChunkIndex === -1 ? terraformLogChunks.length - 1 : errorChunkIndex) + 1,
    };
  }

  /**
   * A Terraform log as text, each process's start and exit on a line of its own, cut on line boundaries into
   * chunks of at most `TERRAFORM_LOG_CHUNK_CHARACTER_LIMIT` characters.
   */
  private static chunkTerraformLog(terraformLog: TerraformLogFile): string[] {
    // Write the log as text.
    const lines: string[] = [];
    for (const record of terraformLog.outputs) {
      if (record.type === 'started') {
        lines.push(`[process ${record.process}] $ ${record.binary} ${record.args.join(' ')} (in ${record.dir})`);
      } else if (record.type === 'output') {
        lines.push(...record.text.replace(/\n$/, '').split('\n'));
      } else {
        lines.push(`[process ${record.process}] exited with ${record.exitCode}`);
      }
    }

    // Cut it into chunks, splitting a line longer than a chunk.
    const chunks: string[] = [];
    let chunk = '';
    for (const line of lines) {
      for (let start = 0; start === 0 || start < line.length; start += this.TERRAFORM_LOG_CHUNK_CHARACTER_LIMIT) {
        const piece = line.slice(start, start + this.TERRAFORM_LOG_CHUNK_CHARACTER_LIMIT);
        if (chunk && chunk.length + piece.length + 1 > this.TERRAFORM_LOG_CHUNK_CHARACTER_LIMIT) {
          chunks.push(chunk);
          chunk = '';
        }
        chunk = chunk ? `${chunk}\n${piece}` : piece;
      }
    }
    if (chunk) {
      chunks.push(chunk);
    }
    return chunks;
  }
}
