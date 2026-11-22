import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { KnowledgeIndexService } from '../../knowledge/knowledge-index/knowledge-index.service.js';
import { OctoMcpServer } from '../../octo-mcp.server.js';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';

/**
 * A client connected to a new server, asking nothing of the user unless `elicit` answers for them.
 */
async function connect(
  elicit?: () => { action: 'accept' | 'decline'; content?: { allowDestroy: boolean } },
): Promise<Client> {
  const client = new Client(
    { name: 'a-client', version: '0.0.0' },
    { capabilities: elicit ? { elicitation: {} } : {} },
  );
  if (elicit) {
    client.setRequestHandler(ElicitRequestSchema, async () => elicit());
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await new OctoMcpServer('0.2.2', new KnowledgeIndexService([])).mcpServer.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

const textOf = (result: Awaited<ReturnType<Client['callTool']>>): string =>
  (result.content as { text: string }[]).map(({ text }) => text).join('\n');

describe('RunOctoTool UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-run-octo-'));
    await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });

    // Install an octo-build whose CLI prints what it ran, and writes a journal when asked to.
    const cliDirectory = join(projectDirectory, 'node_modules', '@quadnix', 'octo-build');
    await mkdir(join(cliDirectory, 'dist'), { recursive: true });
    await writeFile(
      join(cliDirectory, 'package.json'),
      JSON.stringify({ bin: { octo: './dist/index.js' }, name: '@quadnix/octo-build', version: '0.2.2' }),
    );
    await writeFile(
      join(cliDirectory, 'dist', 'index.js'),
      [
        "import { mkdirSync, writeFileSync } from 'node:fs';",
        "console.log('ran ' + process.argv.slice(2).join(' '));",
        "if (process.argv.includes('--journal')) {",
        "  mkdirSync('.octo', { recursive: true });",
        '  const commandId = `${Date.now()}-0a1b2c3d`;',
        "  const header = { command: 'validate', commandId, startedAt: Date.now(), version: 1 };",
        '  writeFileSync(`.octo/journal.${commandId}.validate.json`, JSON.stringify({ ...header, entries: [] }));',
        '}',
        "process.exit(process.argv.includes('--fail') ? 1 : 0);",
      ].join('\n'),
    );
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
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

    it('should report a command that failed before writing a journal, without pointing at one', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['--fail'], command: 'validate', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('exited with 1');
      expect(textOf(result)).not.toContain('run:');
    });

    it('should report a failed command, and point at the journal it wrote', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['--fail', '--journal'], command: 'validate', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toMatch(/`read` "run:\d+-[0-9a-f]{8}" with `projectDirectory`/);
    });

    it('should refuse a directory that does not exist', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { command: 'create-app', projectDirectory: join(projectDirectory, 'missing') },
        name: 'run_octo',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('No directory');
    });

    it('should run a scaffold in a project with no octo.yaml', async () => {
      await rm(join(projectDirectory, 'octo.yaml'));
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['-n', 'my-module'], command: 'create-module', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBeUndefined();
      expect(textOf(result)).toContain('ran create-module -n my-module');
    });

    it('should run the installed CLI once the user allowed the deletions', async () => {
      const client = await connect(() => ({ action: 'accept', content: { allowDestroy: true } }));

      const result = await client.callTool({
        arguments: { arguments: ['--allowDestroy'], command: 'apply', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBeUndefined();
      expect(textOf(result)).toContain('ran apply --allowDestroy');
      expect(result.structuredContent).toEqual({ exitCode: 0, output: 'ran apply --allowDestroy\n' });
    });
  });
});
