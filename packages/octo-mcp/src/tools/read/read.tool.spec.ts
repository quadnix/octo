import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { type KnowledgeChunk, KnowledgeIndex } from '../../knowledge/knowledge-index.js';
import { ReadTool } from './read.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

const COMMAND_ID = '1767225610000-1b2c3d4e';

const chunk = (address: string, title: string, content: string): KnowledgeChunk => ({
  address,
  content,
  keywords: [],
  names: [],
  source: 'page',
  summary: '',
  title,
});

describe('ReadTool UT', () => {
  const tool = new ReadTool({
    knowledge: new KnowledgeIndex(
      [
        chunk('/docs/techniques/schema', 'Schema', 'Two modules must agree.'),
        chunk('/docs/techniques/schema#declaring-one', 'Schema › Declaring one', '## Declaring one\n\nA class.'),
      ],
      "# Octo's docs\n\n- /docs/techniques/schema — Schema: how two modules agree on a shape.",
    ),
    server: new McpServer({ name: 'octo', version: '0.2.2' }),
    version: '0.2.2',
  });

  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-read-'));
    await mkdir(join(projectDirectory, '.octo'));
    await writeFile(
      join(projectDirectory, 'octo.yaml'),
      'settings:\n  stateProvider:\n    type: LocalStateProvider\n    statePath: .octo\n',
    );
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should answer the map of the docs', async () => {
      const result = await tool.handle({ address: 'map' });

      expect(textOf(result)).toContain('- /docs/techniques/schema — Schema: how two modules agree on a shape.');
    });

    it('should refuse the newest command of a project that ran none', async () => {
      const result = await tool.handle({ address: 'run:last', projectDirectory });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('No octo command has run in');
    });

    it("should answer the newest command with every error Terraform printed, and list a module's output", async () => {
      // An apply that failed on one module's bucket.
      const header = { command: 'apply', commandId: COMMAND_ID, host: 'laptop', startedAt: 1767225610000, version: 1 };
      await writeFile(
        join(projectDirectory, '.octo', `journal.${COMMAND_ID}.apply.json`),
        JSON.stringify({
          ...header,
          entries: [
            {
              name: '',
              payload: { error: { message: 'Terraform exited with 1!', name: 'Error' } },
              sequence: 1,
              time: 1,
              type: 'CommandFailedEvent',
            },
          ],
        }),
      );
      await writeFile(
        join(projectDirectory, '.octo', `journal.${COMMAND_ID}.apply.terraform.json`),
        JSON.stringify({
          ...header,
          outputs: [
            {
              process: 1,
              sequence: 2,
              stream: 'stdout',
              text:
                'ERROR  [receipts-module] terraform: │ Error: creating S3 Bucket (shop-receipts): BucketAlreadyExists\n' +
                'ERROR  [receipts-module] terraform: ╵\n',
              time: 2,
              type: 'output',
            },
          ],
        }),
      );

      const result = await tool.handle({ address: 'run:last', projectDirectory });

      expect(textOf(result)).toContain(`(run:${COMMAND_ID})`);
      expect(textOf(result)).toContain('- Error: Terraform exited with 1!');
      expect(textOf(result)).toContain(
        `<!-- run:${COMMAND_ID}#receipts-module-error-1 -->\nterraform: │ Error: creating S3 Bucket (shop-receipts): BucketAlreadyExists`,
      );
      expect(textOf(result)).toContain(`Under it:\n\n- run:${COMMAND_ID}#receipts-module — `);
    });

    it('should refuse an address the docs do not have', async () => {
      const result = await tool.handle({ address: '/docs/techniques/hooks' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Nothing at "/docs/techniques/hooks"!');
    });

    it('should answer a page with the titles of its sections', async () => {
      const result = await tool.handle({ address: '/docs/techniques/schema' });

      expect(textOf(result)).toBe(
        '# Schema\n\n(/docs/techniques/schema)\n\nTwo modules must agree.\n\n' +
          'Under it:\n\n- /docs/techniques/schema#declaring-one — Schema › Declaring one',
      );
    });

    it('should answer a page whole, its sections included', async () => {
      const result = await tool.handle({ address: '/docs/techniques/schema', whole: true });

      expect(textOf(result)).toContain('<!-- /docs/techniques/schema#declaring-one -->\n## Declaring one\n\nA class.');
    });

    it('should read a full docs-site link as its address', async () => {
      const result = await tool.handle({ address: 'https://octo.quadnix.com/docs/techniques/schema#declaring-one' });

      expect(result.isError).toBeUndefined();
      expect(textOf(result)).toContain('A class.');
    });
  });
});
