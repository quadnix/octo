import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { KnowledgeIndex } from '../../knowledge/knowledge-index.js';
import { SearchDocsTool } from './search-docs.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

describe('SearchDocsTool UT', () => {
  const tool = new SearchDocsTool({
    knowledge: new KnowledgeIndex([
      {
        address: '/docs/reference/cli#lock',
        content: 'Takes the app lock.',
        keywords: [],
        names: ['--lockId'],
        source: 'page',
        summary: 'Takes the app lock.',
        title: 'CLI › lock',
      },
    ]),
    server: new McpServer({ name: 'octo', version: '0.2.2' }),
    version: '0.2.2',
  });

  describe('handle()', () => {
    it('should say when nothing matches', async () => {
      const result = await tool.handle({ query: 'kubernetes' });

      expect(textOf(result)).toBe('Nothing in the docs matches "kubernetes".');
      expect(result.structuredContent).toEqual({ hits: [] });
    });

    it('should answer each hit as its address, title and first sentence', async () => {
      const result = await tool.handle({ query: 'lockId' });

      expect(textOf(result)).toBe('- /docs/reference/cli#lock — CLI › lock: Takes the app lock.');
    });
  });
});
