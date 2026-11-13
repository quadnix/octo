import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should refuse a directory with no octo.yaml', async () => {
      const result = await new ExplainLastRunTool().handle({ projectDirectory });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(`No octo.yaml in "${projectDirectory}"!`);
    });

    it('should say when no command ran yet', async () => {
      await writeFile(
        join(projectDirectory, 'octo.yaml'),
        'settings:\n  stateProvider:\n    type: LocalStateProvider\n    statePath: .octo\n',
      );

      const result = await new ExplainLastRunTool().handle({ projectDirectory });

      expect(textOf(result)).toContain('No octo command has run in this project yet');
      expect(result.structuredContent).toEqual({ lock: 'State is local, so no lock is shared.' });
    });
  });
});
