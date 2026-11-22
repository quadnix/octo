import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { KnowledgeIndex } from '../../knowledge/knowledge-index.js';
import { ModuleKnowledge } from '../../knowledge/module-knowledge.js';
import { SearchTool } from './search.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

describe('SearchTool UT', () => {
  const tool = new SearchTool({
    knowledge: new KnowledgeIndex([
      {
        address: '/docs/reference/cli',
        collection: 'Guides',
        content: 'Takes the app lock.',
        division: 'Reference',
        names: [],
        summary: 'Every command Octo has.',
        title: 'CLI',
      },
      {
        address: '/sdk/octo/class/AppLockError',
        collection: 'Errors',
        content: '',
        division: 'Transaction',
        names: ['AppLockError'],
        summary: '',
        title: 'AppLockError',
      },
    ]),
    modules: new ModuleKnowledge(),
    server: new McpServer({ name: 'octo', version: '0.2.2' }),
    version: '0.2.2',
  });

  describe('handle()', () => {
    it('should refuse a collection the docs do not have, naming those they have', async () => {
      const result = await tool.handle({ collection: 'Kubernetes' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe('No collection "Kubernetes"! The collections are: "Guides", "Errors".');
    });

    it('should say when nothing in the collection matches', async () => {
      const result = await tool.handle({ collection: 'Guides', words: 'kubernetes' });

      expect(textOf(result)).toBe('None in "Guides" matches "kubernetes".');
      expect(result.structuredContent).toEqual({ entries: [] });
    });

    it('should answer each entry as its address, title and summary', async () => {
      const result = await tool.handle({ collection: 'Guides' });

      expect(textOf(result)).toBe('- /docs/reference/cli — CLI: Every command Octo has.');
    });

    it('should answer an entry with no summary by its address and title', async () => {
      const result = await tool.handle({ collection: 'Errors', words: 'AppLockError' });

      expect(textOf(result)).toBe('- /sdk/octo/class/AppLockError — AppLockError');
    });
  });
});
