import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// eslint-disable-next-line import/no-unresolved
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
// eslint-disable-next-line import/no-unresolved
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { OctoMcpServer } from './octo-mcp.server.js';

describe('OctoMcpServer UT', () => {
  let client: Client;
  let docsDirectory: string;

  beforeEach(async () => {
    docsDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-server-'));
    await mkdir(docsDirectory, { recursive: true });
    await writeFile(join(docsDirectory, 'index.md'), '- `pages/cli.mdx` — CLI.\n');

    client = new Client({ name: 'a-client', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await new OctoMcpServer('0.2.2', docsDirectory).mcpServer.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await rm(docsDirectory, { force: true, recursive: true });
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
        'show_graph',
        'sign_in',
        'sign_out',
        'status',
      ]);
      expect(tools.every(({ outputSchema }) => outputSchema?.type === 'object')).toBe(true);
    });

    it('should answer a tool call with structured content its schema accepts', async () => {
      const result = await client.callTool({ arguments: {}, name: 'read_docs' });

      expect(result.structuredContent).toEqual({
        content: '# Octo 0.2.2\n\n- `pages/cli.mdx` — CLI.\n',
        file: 'index.md',
      });
    });
  });
});
