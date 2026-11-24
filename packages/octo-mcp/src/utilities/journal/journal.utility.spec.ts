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

  describe('findCommandFiles()', () => {
    it('should answer the journal and the Terraform log of a command, where they sit', async () => {
      const command = { command: 'apply', commandId: '1794446985624-bafbed9a' };
      await writeFile(join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.json'), '{}');
      await writeFile(join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.terraform.json'), '{}');

      await expect(JournalUtility.findCommandFiles(stateDirectory, command)).resolves.toEqual([
        join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.json'),
        join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.terraform.json'),
      ]);
    });

    it('should answer nothing for a command that left no file', async () => {
      await expect(
        JournalUtility.findCommandFiles(stateDirectory, { command: 'apply', commandId: '1794446985624-bafbed9a' }),
      ).resolves.toEqual([]);
    });
  });

  describe('holdsCommand()', () => {
    it('should find a command by its journal file name, and no other file', async () => {
      await writeFile(join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.terraform.json'), '{}');
      await writeFile(join(stateDirectory, 'journal.1794446900000-0a1b2c3d.generate.json'), '{}');

      await expect(JournalUtility.holdsCommand(stateDirectory, '1794446900000-0a1b2c3d')).resolves.toBe(true);
      await expect(JournalUtility.holdsCommand(stateDirectory, '1794446985624-bafbed9a')).resolves.toBe(false);
    });
  });

  describe('readJournals()', () => {
    it('should read each journal, and no other file', async () => {
      const journal = { ...header('1794446985624-bafbed9a', 'apply'), entries: [] };
      await writeFile(join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.json'), JSON.stringify(journal));
      await writeFile(join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.terraform.json'), '{}');
      await writeFile(join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.fa8ee6af7e593e63.json'), '{}');
      await writeFile(join(stateDirectory, 'models.json'), '{}');

      await expect(JournalUtility.readJournals(stateDirectory)).resolves.toEqual([journal]);
    });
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
  });
});
