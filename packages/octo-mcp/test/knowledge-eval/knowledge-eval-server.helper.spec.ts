import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';
import { ModuleKnowledgeService } from '../../src/knowledge/module-knowledge/module-knowledge.service.js';
import { KnowledgeEvalServerHelper } from './knowledge-eval-server.helper.js';

const PROJECT = join(import.meta.dirname, 'project');

const CHUNKS: KnowledgeChunk[] = [
  {
    address: '/docs/techniques/hooks',
    collection: 'Guides',
    content: 'Hooks.',
    division: 'Techniques',
    names: [],
    summary: 'Run your own code before and after an action.',
    title: 'Hooks',
  },
  {
    address: '/sdk/octo/class/AppLockError',
    collection: 'Errors',
    content: 'AppLockError.',
    names: ['AppLockError'],
    summary: 'Thrown when the app lock is held.',
    title: 'AppLockError',
  },
];

describe('KnowledgeEvalServerHelper UT', () => {
  describe('start()', () => {
    it("should serve the server's instructions, `search` and `read`, recording each call and what it found", async () => {
      const server = new KnowledgeEvalServerHelper(
        new KnowledgeIndexService(CHUNKS),
        new ModuleKnowledgeService(),
        '0.0.0',
      );
      const client = new Client({ name: 'knowledge-eval-spec', version: '0.0.0' });
      await client.connect(new StreamableHTTPClientTransport(new URL(await server.start())));

      try {
        expect(client.getInstructions()).toMatch(/^1\. In a project with an `octo.yaml`/);
        expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(['search', 'read']);

        await client.callTool({ arguments: { collection: 'Errors', words: 'lock' }, name: 'search' });
        await client.callTool({ arguments: { collection: 'Nowhere' }, name: 'search' });
        await client.callTool({ arguments: { address: '/docs/techniques/hooks#on-commit' }, name: 'read' });
        await client.callTool({ arguments: { address: '/docs/missing' }, name: 'read' });
        await client.callTool({ arguments: { address: 'run:last', projectDirectory: PROJECT }, name: 'read' });

        expect(server.calls).toEqual([
          { collection: 'Errors', found: ['/sdk/octo/class/AppLockError'], tool: 'search', words: 'lock' },
          { collection: 'Nowhere', tool: 'search' },
          { address: '/docs/techniques/hooks#on-commit', read: '/docs/techniques/hooks', tool: 'read' },
          { address: '/docs/missing', tool: 'read' },
          {
            address: 'run:last',
            projectDirectory: PROJECT,
            read: 'run:1795750495932-5146b487',
            tool: 'read',
          },
        ]);
      } finally {
        await client.close();
        await server.close();
      }
    });
  });
});
