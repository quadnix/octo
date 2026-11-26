import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { KnowledgeIndexService } from '../../knowledge/knowledge-index/knowledge-index.service.js';
import type { KnowledgeChunk } from '../../knowledge/knowledge-index/knowledge-index.type.js';
import { ModuleKnowledgeService } from '../../knowledge/module-knowledge/module-knowledge.service.js';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { ReadTool } from './read.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

const COMMAND_ID = '1767225610000-1b2c3d4e';

const chunk = (address: string, title: string, content: string, collection = 'Guides'): KnowledgeChunk => ({
  address,
  collection,
  content,
  names: [],
  summary: '',
  title,
});

describe('ReadTool UT', () => {
  const tool = new ReadTool({
    knowledge: new KnowledgeIndexService([
      chunk('/docs/techniques/schema', 'Schema', 'Two modules must agree.\n\n## Declaring one\n\nA class.'),
      chunk('/sdk/octo-build#generateCommand', 'generate', 'Writes the Terraform.', 'CLI'),
    ]),
    modules: new ModuleKnowledgeService(),
    server: new McpServer({ name: 'octo', version: '0.2.2' }),
    version: '0.2.2',
  });

  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-read-'));
    await mkdir(join(projectDirectory, '.octo'));
    await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it("should name the other entries of a declaration's division, and none of a docs page's", async () => {
      const divided = new ReadTool({
        knowledge: new KnowledgeIndexService([
          { ...chunk('/sdk/aws/class/QueueModule', 'QueueModule', 'A queue.', 'Modules'), division: 'Service/Queue' },
          {
            ...chunk('/sdk/aws/class/QueueModuleSchema', 'QueueModuleSchema', 'Its inputs.', 'Modules'),
            division: 'Service/Queue',
          },
          { ...chunk('/docs/techniques/schema', 'Schema', 'Two modules.'), division: 'Techniques' },
          { ...chunk('/docs/techniques/anchors', 'Anchors', 'Join nodes.'), division: 'Techniques' },
        ]),
        modules: new ModuleKnowledgeService(),
        server: new McpServer({ name: 'octo', version: '0.2.2' }),
        version: '0.2.2',
      });

      const declaration = textOf(await divided.handle({ address: '/sdk/aws/class/QueueModuleSchema' }));
      const page = textOf(await divided.handle({ address: '/docs/techniques/schema' }));

      expect(declaration).toContain('Same subject, read each that bears on the request:');
      expect(declaration).toContain('- /sdk/aws/class/QueueModule — QueueModule');
      expect(declaration).not.toContain('- /sdk/aws/class/QueueModuleSchema —');
      expect(page).not.toContain('Same subject');
    });

    it('should answer the map of the docs', async () => {
      const result = await tool.handle({ address: 'map' });

      expect(textOf(result)).toContain('- Guides, 1 entry\n- CLI, 1 entry');
      expect(result._meta).toEqual({ address: 'map' });
    });

    it('should refuse the newest command of a project that ran none', async () => {
      const result = await tool.handle({ address: 'run:last', projectDirectory });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('No octo command has run in');
    });

    it('should answer the newest command with every event it recorded', async () => {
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
      const result = await tool.handle({ address: 'run:last', projectDirectory });

      expect(textOf(result)).toContain(`(run:${COMMAND_ID})`);
      expect(result._meta).toEqual({ address: `run:${COMMAND_ID}` });
      expect(textOf(result)).toContain(
        'CommandFailedEvent {"error":{"message":"Terraform exited with 1!","name":"Error"}}',
      );
    });

    it('should refuse an address the docs do not have', async () => {
      const result = await tool.handle({ address: '/docs/techniques/hooks' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Nothing at "/docs/techniques/hooks"!');
    });

    it('should answer a page whole', async () => {
      const result = await tool.handle({ address: '/docs/techniques/schema' });

      expect(textOf(result)).toBe(
        '# Schema\n\n(/docs/techniques/schema)\n\nTwo modules must agree.\n\n## Declaring one\n\nA class.',
      );
    });

    it('should list the entries under an address', async () => {
      const result = await tool.handle({ address: '/sdk/octo-build' });

      expect(textOf(result)).toContain('Under it:\n\n- /sdk/octo-build#generateCommand — generate');
    });

    it('should read an entry at a heading, and a full docs-site link to any other heading as its page', async () => {
      const entry = await tool.handle({ address: '/sdk/octo-build#generateCommand' });
      const page = await tool.handle({ address: 'https://octo.quadnix.com/docs/techniques/schema#declaring-one' });

      expect(textOf(entry)).toContain('Writes the Terraform.');
      expect(page.isError).toBeUndefined();
      expect(textOf(page)).toContain('(/docs/techniques/schema)');
    });
  });
});
