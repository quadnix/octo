import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { KnowledgeIndex } from './knowledge/knowledge-index.js';
import { OctoMcpServer } from './octo-mcp.server.js';

describe('OctoMcpServer UT', () => {
  let client: Client;

  beforeEach(async () => {
    const knowledge = new KnowledgeIndex([
      {
        address: '/docs/reference/cli',
        content: 'Every command Octo has, and every flag.',
        keywords: [],
        names: [],
        source: 'page',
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
        'explain_last_run',
        'finish_sign_in',
        'read_docs',
        'run_octo',
        'search_docs',
        'show_graph',
        'sign_in',
        'sign_out',
        'status',
      ]);
      expect(tools.every(({ outputSchema }) => outputSchema?.type === 'object')).toBe(true);
    });

    it('should answer a tool call with structured content its schema accepts', async () => {
      const result = await client.callTool({ arguments: { query: 'every flag' }, name: 'search_docs' });

      expect(result.structuredContent).toEqual({
        hits: [
          {
            address: '/docs/reference/cli',
            source: 'page',
            summary: 'Every command Octo has, and every flag.',
            title: 'CLI',
          },
        ],
      });
    });
  });
});
