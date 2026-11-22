import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { KnowledgeIndex } from '../../knowledge/knowledge-index.js';
import { ModuleKnowledge } from '../../knowledge/module-knowledge.js';
import { ProjectKnowledge } from '../../knowledge/project-knowledge.js';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { IndexModulesTool } from './index-modules.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

describe('IndexModulesTool UT', () => {
  let modules: ModuleKnowledge;
  let projectDirectory: string;
  let tool: IndexModulesTool;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-index-modules-'));
    modules = new ModuleKnowledge();
    tool = new IndexModulesTool({
      knowledge: new KnowledgeIndex([]),
      modules,
      server: new McpServer({ name: 'octo', version: '0.2.2' }),
      version: '0.2.2',
    });
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should refuse a directory without a definition file', async () => {
      const result = await tool.handle({ projectDirectory });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(`No octo.yaml in "${projectDirectory}"!`);
    });

    it("should index the project's modules for the project's index, and answer what it read", async () => {
      await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
      await mkdir(join(projectDirectory, 'src'));
      await writeFile(
        join(projectDirectory, 'src', 'index.ts'),
        '/**\n * Gives the shop a queue.\n *\n * @group Modules/Queue\n */\nexport class ShopQueueModule {}\n',
      );

      const result = await tool.handle({ projectDirectory });

      expect(result.structuredContent).toEqual({
        collections: [{ entries: 1, name: 'Modules' }],
        read: ['src/index.ts'],
        unread: [],
      });
      expect(textOf(result)).toBe('Read: src/index.ts.\n- Modules, 1 entry');
      const index = (await ProjectKnowledge.readIndex(projectDirectory, modules))!;
      expect(index.lookup('Modules', 'queue')!.map(({ address }) => address)).toEqual([
        'project:src/index.ts#ShopQueueModule',
      ]);
    }, 30_000);
  });
});
