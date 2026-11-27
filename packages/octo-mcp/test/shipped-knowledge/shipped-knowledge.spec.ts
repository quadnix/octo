import { statSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { OctoMcpServer } from '../../src/octo-mcp.server.js';
import { ShippedKnowledgeUtility } from './shipped-knowledge.utility.js';

/**
 * What the server hands an agent, as measured when each was last reviewed: a size past its ceiling fails, and
 * raising a ceiling is a reviewed change to its number.
 */
const CEILINGS = {
  entries: 488,
  instructionsCharacters: 3389,
  knowledgeBytes: 995675,
  mapCharacters: 3001,
  toolDescriptionsCharacters: 2409,
};

describe('Shipped knowledge UT', () => {
  let sizes: typeof CEILINGS;

  beforeAll(async () => {
    const { chunks } = ShippedKnowledgeUtility.read();
    const knowledge = new KnowledgeIndexService(chunks);
    const client = new Client({ name: 'a-client', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await new OctoMcpServer('0.0.0', knowledge).mcpServer.connect(serverTransport);
    await client.connect(clientTransport);

    const { tools } = await client.listTools();
    sizes = {
      entries: chunks.length,
      instructionsCharacters: client.getInstructions()!.length,
      knowledgeBytes: statSync(ShippedKnowledgeUtility.PATH).size,
      mapCharacters: knowledge.map.length,
      toolDescriptionsCharacters: tools.reduce((total, { description }) => total + (description ?? '').length, 0),
    };
  });

  describe('sizes', () => {
    it.each(Object.keys(CEILINGS) as (keyof typeof CEILINGS)[])('should keep %s within its ceiling', (size) => {
      expect(sizes[size]).toBeLessThanOrEqual(CEILINGS[size]);
    });
  });
});
