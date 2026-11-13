import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// eslint-disable-next-line import/no-unresolved
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
// eslint-disable-next-line import/no-unresolved
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
// eslint-disable-next-line import/no-unresolved
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { OctoMcpServer } from './octo-mcp.server.js';

let docsDirectory: string;

/**
 * A client connected to a new server of `version`, asking nothing of the user unless `elicit` answers for them.
 */
async function connect(
  elicit?: () => { action: 'accept' | 'decline'; content?: { allowDestroy: boolean } },
  version = '0.2.2',
): Promise<Client> {
  const client = new Client(
    { name: 'a-client', version: '0.0.0' },
    { capabilities: elicit ? { elicitation: {} } : {} },
  );
  if (elicit) {
    client.setRequestHandler(ElicitRequestSchema, async () => elicit());
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await new OctoMcpServer(version, docsDirectory).mcpServer.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

const textOf = (result: Awaited<ReturnType<Client['callTool']>>): string =>
  (result.content as { text: string }[]).map(({ text }) => text).join('\n');

describe('OctoMcpServer UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-server-'));
    await writeFile(
      join(projectDirectory, 'octo.yaml'),
      'settings:\n  stateProvider:\n    type: LocalStateProvider\n    statePath: .octo\n',
    );

    // Write the docs the server ships.
    docsDirectory = join(projectDirectory, 'docs');
    await mkdir(join(docsDirectory, 'pages'), { recursive: true });
    await writeFile(join(docsDirectory, 'index.md'), '- `pages/cli.mdx` — CLI.\n');
    await writeFile(join(docsDirectory, 'pages', 'cli.mdx'), 'The CLI.\n');
    await writeFile(join(projectDirectory, 'secret.txt'), 'not docs\n');

    // Install an octo-build whose CLI prints what it ran.
    const cliDirectory = join(projectDirectory, 'node_modules', '@quadnix', 'octo-build');
    await mkdir(join(cliDirectory, 'dist'), { recursive: true });
    await writeFile(
      join(cliDirectory, 'package.json'),
      JSON.stringify({ name: '@quadnix/octo-build', version: '0.2.2' }),
    );
    await writeFile(
      join(cliDirectory, 'dist', 'index.js'),
      "console.log('ran ' + process.argv.slice(2).join(' '));\nprocess.exit(process.argv.includes('--fail') ? 1 : 0);\n",
    );
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('instructions', () => {
    it('should tell the agent never to pass --allowDestroy on its own', async () => {
      const client = await connect();

      expect(client.getInstructions()).toContain('Never add `--allowDestroy` on your own');
    });
  });

  describe('read_docs', () => {
    it('should refuse a file outside the docs', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { file: '../secret.txt' },
        name: 'read_docs',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('No such file');
    });

    it('should answer with the index, under the version it describes', async () => {
      const client = await connect();

      const result = await client.callTool({ arguments: {}, name: 'read_docs' });

      expect(textOf(result)).toBe('# Octo 0.2.2\n\n- `pages/cli.mdx` — CLI.\n');
    });

    it('should answer with one file, named as the index names it', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { file: 'pages/cli.mdx' },
        name: 'read_docs',
      });

      expect(textOf(result)).toBe('The CLI.\n');
    });
  });

  describe('run_octo', () => {
    it('should refuse --allowDestroy the user did not confirm, where the client cannot ask them', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['--allowDestroy'], command: 'apply', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Refusing --allowDestroy');
    });

    it('should run nothing when the user declines the deletions', async () => {
      const client = await connect(() => ({ action: 'decline' }));

      const result = await client.callTool({
        arguments: { arguments: ['--allowDestroy'], command: 'apply', projectDirectory },
        name: 'run_octo',
      });

      expect(textOf(result)).toBe('The user did not allow the deletions, so nothing ran.');
    });

    it('should report a failed command, and point at its journal', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['--fail'], command: 'validate', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('exited with 1');
      expect(textOf(result)).toContain('explain_last_run');
    });

    it('should run the installed CLI once the user allowed the deletions', async () => {
      const client = await connect(() => ({ action: 'accept', content: { allowDestroy: true } }));

      const result = await client.callTool({
        arguments: { arguments: ['--allowDestroy'], command: 'apply', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBeUndefined();
      expect(textOf(result)).toContain('ran apply --allowDestroy');
    });
  });

  describe('status', () => {
    it('should name the installed packages and the local state', async () => {
      const client = await connect();

      const result = await client.callTool({ arguments: { projectDirectory }, name: 'status' });

      expect(textOf(result)).toContain('Installed: @quadnix/octo-build@0.2.2.');
      expect(textOf(result)).toContain(`State is local, in "${join(projectDirectory, '.octo')}".`);
    });

    it('should name a project running another version than the docs describe', async () => {
      const client = await connect(undefined, '0.2.3');

      const result = await client.callTool({ arguments: { projectDirectory }, name: 'status' });

      expect(textOf(result)).toContain('The docs describe octo 0.2.3, but the project runs octo 0.2.2.');
    });
  });
});
