import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ExplainLastRunTool } from './explain-last-run.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

describe('ExplainLastRunTool UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-explain-last-run-'));
  });

  const writeDefinition = (): Promise<void> =>
    writeFile(
      join(projectDirectory, 'octo.yaml'),
      'settings:\n  stateProvider:\n    type: LocalStateProvider\n    statePath: .octo\n',
    );

  /**
   * A project whose last command, an apply, failed with one line of Terraform error.
   */
  const writeLog = async (): Promise<void> => {
    await writeDefinition();
    const stateDirectory = join(projectDirectory, '.octo');
    const header = { command: 'apply', commandId: '1794446985624-bafbed9a', startedAt: 1, version: 1 };
    await mkdir(stateDirectory, { recursive: true });
    await writeFile(
      join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.json'),
      JSON.stringify({ ...header, entries: [] }),
    );
    await writeFile(
      join(stateDirectory, 'journal.1794446985624-bafbed9a.apply.terraform.json'),
      JSON.stringify({
        ...header,
        outputs: [
          { process: 1, sequence: 1, stream: 'stderr', text: 'Error: AccessDenied\n', time: 1, type: 'output' },
        ],
      }),
    );
  };

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should refuse a directory with no octo.yaml', async () => {
      const result = await new ExplainLastRunTool().handle({ projectDirectory });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(`No octo.yaml in "${projectDirectory}"!`);
    });

    it('should refuse a chunk the Terraform log does not have', async () => {
      await writeLog();

      const result = await new ExplainLastRunTool().handle({ chunk: 2, projectDirectory });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe("No chunk 2! The last command's Terraform log has 1.");
    });

    it('should say when no command ran yet', async () => {
      await writeDefinition();

      const result = await new ExplainLastRunTool().handle({ projectDirectory });

      expect(textOf(result)).toContain('No octo command has run in this project yet');
      expect(result.structuredContent).toEqual({ lock: 'State is local, so no lock is shared.' });
    });

    it('should summarize the newest command with the chunk of its Terraform log holding the error', async () => {
      await writeLog();

      const result = await new ExplainLastRunTool().handle({ projectDirectory });

      expect(textOf(result)).toContain('Terraform log, chunk 1 of 1, the one most likely to hold the error.');
      expect(result.structuredContent).toMatchObject({
        terraformLog: { chunk: 1, chunkCount: 1, text: 'Error: AccessDenied' },
      });
    });

    it('should answer with one chunk alone', async () => {
      await writeLog();

      const result = await new ExplainLastRunTool().handle({ chunk: 1, projectDirectory });

      expect(textOf(result)).toBe('Terraform log, chunk 1 of 1:\n\nError: AccessDenied');
      expect(result.structuredContent).toEqual({
        terraformLog: { chunk: 1, chunkCount: 1, text: 'Error: AccessDenied' },
      });
    });
  });
});
