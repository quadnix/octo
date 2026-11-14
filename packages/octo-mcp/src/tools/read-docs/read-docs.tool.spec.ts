import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { type KnowledgeChunk, KnowledgeIndex } from '../../knowledge/knowledge-index.js';
import { ReadDocsTool } from './read-docs.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

const chunk = (address: string, title: string, content: string): KnowledgeChunk => ({
  address,
  content,
  keywords: [],
  names: [],
  source: 'page',
  summary: '',
  title,
});

describe('ReadDocsTool UT', () => {
  const tool = new ReadDocsTool({
    knowledge: new KnowledgeIndex([
      chunk('/docs/techniques/schema', 'Schema', 'Two modules must agree.'),
      chunk('/docs/techniques/schema#declaring-one', 'Schema › Declaring one', '## Declaring one\n\nA class.'),
    ]),
    server: new McpServer({ name: 'octo', version: '0.2.2' }),
    version: '0.2.2',
  });

  describe('handle()', () => {
    it('should refuse an address the docs do not have', async () => {
      const result = await tool.handle({ address: '/docs/techniques/hooks' });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('No docs at "/docs/techniques/hooks"!');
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
