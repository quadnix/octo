import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JournalUtility } from './journal.utility.js';

const header = (commandId: string, command: string): object => ({
  command,
  commandId,
  host: 'a-host',
  octoVersion: '0.2.2',
  startedAt: Number(commandId.split('-')[0]),
  version: 1,
});

describe('JournalUtility UT', () => {
  let stateDirectory: string;

  beforeEach(async () => {
    stateDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-journal-'));
  });

  afterEach(async () => {
    await rm(stateDirectory, { force: true, recursive: true });
  });

  describe('readLastCommand()', () => {
    it('should answer nothing when no command ran', async () => {
      await expect(JournalUtility.readLastCommand(stateDirectory)).resolves.toBeUndefined();
    });

    it('should read the newest command across the directory and its archives', async () => {
      const archive = join(stateDirectory, 'archives', '1794446972975-67b7efa9');
      await mkdir(archive, { recursive: true });
      await writeFile(
        join(archive, 'journal.1794446985624-bafbed9a.apply.json'),
        JSON.stringify({
          ...header('1794446985624-bafbed9a', 'apply'),
          entries: [
            {
              name: '',
              payload: { command: 'apply', durationInMs: 1 },
              sequence: 1,
              time: 1,
              type: 'CommandFinishedEvent',
            },
          ],
        }),
      );
      await writeFile(
        join(stateDirectory, 'journal.1794446900000-0a1b2c3d.generate.json'),
        JSON.stringify({ ...header('1794446900000-0a1b2c3d', 'generate'), entries: [] }),
      );

      const summary = await JournalUtility.readLastCommand(stateDirectory);

      expect(summary).toMatchObject({ command: 'apply', commandId: '1794446985624-bafbed9a', outcome: 'succeeded' });
    });

    it('should read the error a command failed with, its next step, and its Terraform log', async () => {
      await writeFile(
        join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.json'),
        JSON.stringify({
          ...header('1794446985624-bafbed9a', 'apply'),
          entries: [
            {
              name: '',
              payload: {
                command: 'apply',
                durationInMs: 1,
                error: { message: 'Apply failed!', name: 'Error' },
                nextStep: 'octo apply',
              },
              sequence: 2,
              time: 2,
              type: 'CommandFailedEvent',
            },
          ],
        }),
      );
      await writeFile(
        join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.terraform.json'),
        JSON.stringify({
          ...header('1794446985624-bafbed9a', 'apply'),
          outputs: [
            { process: 1, sequence: 1, stream: 'stdout', text: 'Plan: 1 to add\n', time: 1, type: 'output' },
            { process: 1, sequence: 2, stream: 'stderr', text: 'Error: AccessDenied\n\n', time: 2, type: 'output' },
          ],
        }),
      );

      const summary = await JournalUtility.readLastCommand(stateDirectory);

      expect(summary).toMatchObject({
        errors: ['Apply failed!'],
        nextStep: 'octo apply',
        outcome: 'failed',
        terraformLogChunks: ['Plan: 1 to add\nError: AccessDenied\n'],
        terraformLogProbableChunk: 1,
      });
    });

    it('should cut a long Terraform log into chunks, and point at the first holding an error', async () => {
      await writeFile(
        join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.json'),
        JSON.stringify({ ...header('1794446985624-bafbed9a', 'apply'), entries: [] }),
      );
      const filler = 'x'.repeat(JournalUtility.TERRAFORM_LOG_CHUNK_CHARACTER_LIMIT - 30);
      await writeFile(
        join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.terraform.json'),
        JSON.stringify({
          ...header('1794446985624-bafbed9a', 'apply'),
          outputs: [
            { args: ['apply'], binary: 'terragrunt', dir: '/tf', process: 1, sequence: 1, time: 1, type: 'started' },
            { process: 1, sequence: 2, stream: 'stdout', text: `${filler}\n`, time: 2, type: 'output' },
            { process: 1, sequence: 3, stream: 'stderr', text: '│ Error: AccessDenied\n', time: 3, type: 'output' },
            { process: 1, sequence: 4, stream: 'stdout', text: `${filler}\n`, time: 4, type: 'output' },
            { exitCode: 1, process: 1, sequence: 5, time: 5, type: 'exited' },
          ],
        }),
      );

      const summary = await JournalUtility.readLastCommand(stateDirectory);

      expect(summary!.terraformLogChunks).toEqual([
        '[process 1] $ terragrunt apply (in /tf)',
        `${filler}\n│ Error: AccessDenied`,
        `${filler}\n[process 1] exited with 1`,
      ]);
      expect(summary!.terraformLogProbableChunk).toBe(2);
    });
  });
});
