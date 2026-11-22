import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { KnowledgeIndexService } from './knowledge/knowledge-index/knowledge-index.service.js';
import { OctoMcpServer } from './octo-mcp.server.js';

describe('OctoMcpServer UT', () => {
  let client: Client;

  beforeEach(async () => {
    const knowledge = new KnowledgeIndexService([
      {
        address: '/docs/reference/cli',
        collection: 'Guides',
        content: 'Every command Octo has, and every flag.',
        division: 'Reference',
        names: [],
        summary: 'Every command Octo has, and every flag.',
        title: 'CLI',
      },
    ]);

    client = new Client({ name: 'a-client', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await new OctoMcpServer('0.2.2', knowledge).mcpServer.connect(serverTransport);
    await client.connect(clientTransport);
  });

  describe('constructor()', () => {
    it('should tell the agent never to pass --allowDestroy on its own', () => {
      expect(client.getInstructions()).toContain('Never add `--allowDestroy` on your own');
    });

    it('should register every tool with its output schema', async () => {
      const { tools } = await client.listTools();

      expect(tools.map(({ name }) => name).sort()).toEqual([
        'finish_sign_in',
        'index_modules',
        'read',
        'run_octo',
        'search',
        'show_graph',
        'sign_in',
        'sign_out',
        'status',
      ]);
      expect(tools.every(({ outputSchema }) => outputSchema?.type === 'object')).toBe(true);
    });

    it('should mark only run_octo and sign_out destructive, and the tools that only read as read-only', async () => {
      const { tools } = await client.listTools();
      const hinted = (hint: 'destructiveHint' | 'readOnlyHint'): string[] =>
        tools
          .filter(({ annotations }) => annotations?.[hint])
          .map(({ name }) => name)
          .sort();

      expect(hinted('destructiveHint')).toEqual(['run_octo', 'sign_out']);
      expect(hinted('readOnlyHint')).toEqual(['index_modules', 'read', 'search', 'show_graph', 'status']);
    });

    it('should answer a tool call with structured content its schema accepts', async () => {
      const result = await client.callTool({ arguments: { collection: 'Guides', words: 'cli' }, name: 'search' });

      expect(result.structuredContent).toEqual({
        entries: [
          {
            address: '/docs/reference/cli',
            summary: 'Every command Octo has, and every flag.',
            title: 'CLI',
          },
        ],
      });
    });
  });
});
