import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { KnowledgeIndexService } from '../../knowledge/knowledge-index/knowledge-index.service.js';
import { OctoMcpServer } from '../../octo-mcp.server.js';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';

/**
 * A client connected to a new server.
 */
async function connect(): Promise<Client> {
  const client = new Client({ name: 'a-client', version: '0.0.0' }, { capabilities: {} });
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

    // Install an octo-build whose CLI prints what it ran.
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
        "if (process.argv.includes('--chatty')) {",
        "  for (let line = 1; line <= 150; line++) console.error('log line ' + line);",
        "  mkdirSync('.octo', { recursive: true });",
        '  const commandId = `${Date.now()}-0a1b2c3d`;',
        "  const header = { command: 'validate', commandId, startedAt: Date.now(), version: 1 };",
        '  writeFileSync(`.octo/journal.${commandId}.validate.json`, JSON.stringify({ ...header, entries: [] }));',
        '  writeFileSync(`.octo/journal.${commandId}.validate.terraform.json`, JSON.stringify({ ...header, outputs: [] }));',
        '}',
        "process.exit(process.argv.includes('--fail') ? 1 : 0);",
      ].join('\n'),
    );
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should refuse a project with no octo-build installed', async () => {
      await rm(join(projectDirectory, 'node_modules'), { force: true, recursive: true });
      const client = await connect();

      const result = await client.callTool({
        arguments: { command: 'validate', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('@quadnix/octo-build is not installed');
    });

    it('should report a failed command with its exit code', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['--fail'], command: 'validate', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('exited with 1');
    });

    it('should answer stdout only, and name the files holding the full output', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['--chatty'], command: 'validate', projectDirectory },
        name: 'run_octo',
      });

      expect(textOf(result)).toContain('octo validate --chatty exited with 0.\n\nran validate --chatty\n');
      expect(textOf(result)).not.toContain('log line');
      expect(textOf(result)).toMatch(
        /The full output is in .*journal\.\d+-0a1b2c3d\.validate\.json, .*validate\.terraform\.json on disk; `read` "run:last"/,
      );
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

    it('should run check-rules', async () => {
      const client = await connect();

      const result = await client.callTool({
        arguments: { command: 'check-rules', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBeUndefined();
      expect(textOf(result)).toContain('ran check-rules');
    });

    it('should run a lifecycle command without asking, in a project with no octo.yaml', async () => {
      await rm(join(projectDirectory, 'octo.yaml'));
      const client = await connect();

      const result = await client.callTool({
        arguments: { arguments: ['--allowDestroy'], command: 'apply', projectDirectory },
        name: 'run_octo',
      });

      expect(result.isError).toBeUndefined();
      expect(textOf(result)).toContain('ran apply --allowDestroy\n');
    });
  });
});
