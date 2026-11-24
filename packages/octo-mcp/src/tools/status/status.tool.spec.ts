import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { KnowledgeIndexService } from '../../knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../knowledge/module-knowledge/module-knowledge.service.js';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { StatusTool } from './status.tool.js';

const textOf = (result: CallToolResult): string => (result.content as { text: string }[])[0].text;

describe('StatusTool UT', () => {
  const awsEnvironment = { ...process.env };
  let projectDirectory: string;

  const createTool = (version: string): StatusTool =>
    new StatusTool({
      knowledge: new KnowledgeIndexService([]),
      modules: new ModuleKnowledgeService(),
      server: new McpServer({ name: 'octo', version }),
      version,
    });

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-status-'));

    // Leave the aws CLI no credentials, so it answers without reaching AWS.
    for (const key of Object.keys(process.env).filter((key) => key.startsWith('AWS_'))) {
      delete process.env[key];
    }
    process.env.AWS_CONFIG_FILE = join(projectDirectory, 'aws-config');
    process.env.AWS_SHARED_CREDENTIALS_FILE = join(projectDirectory, 'aws-credentials');

    await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
    const cliDirectory = join(projectDirectory, 'node_modules', '@quadnix', 'octo-build');
    await mkdir(cliDirectory, { recursive: true });
    await writeFile(
      join(cliDirectory, 'package.json'),
      JSON.stringify({ name: '@quadnix/octo-build', version: '0.2.2' }),
    );
    await writeFile(
      join(projectDirectory, 'package.json'),
      JSON.stringify({ dependencies: { '@quadnix/octo-build': '~0.2.2' }, name: 'shop', version: '0.0.1' }),
    );
  });

  afterEach(async () => {
    process.env = { ...awsEnvironment };
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('handle()', () => {
    it('should name the installed packages and the local state', async () => {
      const result = await createTool('0.2.2').handle({ projectDirectory });

      expect(textOf(result)).toContain('Installed: @quadnix/octo-build@0.2.2.');
      expect(textOf(result)).toContain(`State is local, in "${join(projectDirectory, '.octo')}".`);
      expect(textOf(result)).toMatch(/^AWS: no credentials: /m);
      expect(textOf(result)).toContain('Node ');
    });

    it('should name where the server is installed and that the project does not list it', async () => {
      const result = await createTool('0.2.2').handle({ projectDirectory });

      expect(textOf(result)).toMatch(/^This server is installed in ".*octo-mcp"\.$/m);
      expect(textOf(result)).toContain('The project does not list @quadnix/octo-mcp among its dependencies.');
    });

    it('should name the version the project lists the server at', async () => {
      await writeFile(
        join(projectDirectory, 'package.json'),
        JSON.stringify({ devDependencies: { '@quadnix/octo-mcp': '~0.2.2' }, name: 'shop', version: '0.0.1' }),
      );

      const result = await createTool('0.2.2').handle({ projectDirectory });

      expect(textOf(result)).toContain('The project lists @quadnix/octo-mcp at ~0.2.2.');
    });

    it('should say first that octo does not run on Windows', async () => {
      const platform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32' });

      try {
        const result = await createTool('0.2.2').handle({ projectDirectory });

        expect(textOf(result).split('\n')[0]).toBe(
          'Octo does not run on Windows. Ask the user to run it inside WSL, where it runs as on Linux.',
        );
      } finally {
        Object.defineProperty(process, 'platform', { value: platform });
      }
    });

    it('should name each package the project depends on that is older than the server', async () => {
      const result = await createTool('0.2.10').handle({ projectDirectory });

      expect(textOf(result)).toContain(
        'This server and its docs are at 0.2.10.\nOlder than the server in the project: @quadnix/octo-build@0.2.2.',
      );
      expect(textOf(result)).not.toContain('Newer than the server');
    });

    it('should name each package the project depends on that is newer than the server', async () => {
      const result = await createTool('0.2.1').handle({ projectDirectory });

      expect(textOf(result)).toContain(
        'This server and its docs are at 0.2.1.\nNewer than the server in the project: @quadnix/octo-build@0.2.2.',
      );
      expect(textOf(result)).not.toContain('Older than the server');
    });

    it('should not compare a package the project does not depend on', async () => {
      const sdkDirectory = join(projectDirectory, 'node_modules', '@quadnix', 'octo-backend-account-service-sdk');
      await mkdir(sdkDirectory, { recursive: true });
      await writeFile(
        join(sdkDirectory, 'package.json'),
        JSON.stringify({ name: '@quadnix/octo-backend-account-service-sdk', version: '0.0.2' }),
      );

      const result = await createTool('0.2.2').handle({ projectDirectory });

      expect(textOf(result)).toContain('@quadnix/octo-backend-account-service-sdk@0.0.2');
      expect(textOf(result)).not.toContain('This server and its docs are at');
    });
  });
});
