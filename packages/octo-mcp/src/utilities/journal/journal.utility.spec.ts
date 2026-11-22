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

    it('should read the newest command of the newest archive when no command ran since', async () => {
      for (const [commitId, commandId] of [
        ['1794446972975-67b7efa9', '1794446985624-bafbed9a'],
        ['1794440000000-0a1b2c3d', '1794440000001-0a1b2c3d'],
      ]) {
        await mkdir(join(stateDirectory, 'archives', commitId), { recursive: true });
        await writeFile(
          join(stateDirectory, 'archives', commitId, `journal.${commandId}.apply.json`),
          JSON.stringify({ ...header(commandId, 'apply'), entries: [] }),
        );
      }

      const summary = await JournalUtility.readLastCommand(stateDirectory);

      expect(summary).toMatchObject({ command: 'apply', commandId: '1794446985624-bafbed9a' });
    });

    it('should read the newest command of the run in progress before any archive', async () => {
      const archive = join(stateDirectory, 'archives', '1794446972975-67b7efa9');
      await mkdir(archive, { recursive: true });
      await writeFile(
        join(archive, 'journal.1794446985624-bafbed9a.apply.json'),
        JSON.stringify({ ...header('1794446985624-bafbed9a', 'apply'), entries: [] }),
      );
      await writeFile(
        join(stateDirectory, 'journal.1794447000000-0a1b2c3d.generate.json'),
        JSON.stringify({ ...header('1794447000000-0a1b2c3d', 'generate'), entries: [] }),
      );

      const summary = await JournalUtility.readLastCommand(stateDirectory);

      expect(summary).toMatchObject({ command: 'generate', commandId: '1794447000000-0a1b2c3d' });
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
      });
    });
  });
});
