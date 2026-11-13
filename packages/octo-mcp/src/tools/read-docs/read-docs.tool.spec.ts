import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// eslint-disable-next-line import/no-unresolved
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ReadDocsTool } from './read-docs.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

describe('ReadDocsTool UT', () => {
  let directory: string;
  let tool: ReadDocsTool;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'octo-mcp-read-docs-'));
    const docsDirectory = join(directory, 'docs');
    await mkdir(join(docsDirectory, 'pages'), { recursive: true });
    await writeFile(join(docsDirectory, 'index.md'), '- `pages/cli.mdx` — CLI.\n');
    await writeFile(join(docsDirectory, 'pages', 'cli.mdx'), 'The CLI.\n');
    await writeFile(join(directory, 'secret.txt'), 'not docs\n');

    tool = new ReadDocsTool({
      docsDirectory,
      server: new McpServer({ name: 'octo', version: '0.2.2' }),
      version: '0.2.2',
    });
  });

  afterEach(async () => {
    await rm(directory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should refuse a file outside the docs', async () => {
      const result = await tool.handle({ file: '../secret.txt' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('No such file');
    });

    it('should answer with the index, under the version it describes', async () => {
      const result = await tool.handle({});

      expect(textOf(result)).toBe('# Octo 0.2.2\n\n- `pages/cli.mdx` — CLI.\n');
    });

    it('should answer with one file, named as the index names it', async () => {
      const result = await tool.handle({ file: 'pages/cli.mdx' });

      expect(textOf(result)).toBe('The CLI.\n');
      expect(result.structuredContent).toEqual({ content: 'The CLI.\n', file: 'pages/cli.mdx' });
    });
  });
});
