import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jest } from '@jest/globals';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

/**
 * A key chain this machine does not have, so the session is kept in the credentials file.
 */
class MissingKeyChainEntry {
  async deleteCredential(): Promise<boolean> {
    throw new Error('Platform secure storage failure!');
  }

  async getPassword(): Promise<string | null> {
    throw new Error('Platform secure storage failure!');
  }

  async setPassword(): Promise<void> {
    throw new Error('Platform secure storage failure!');
  }
}

jest.unstable_mockModule('@napi-rs/keyring', () => ({ AsyncEntry: MissingKeyChainEntry }));
jest.unstable_mockModule('../utilities/browser/browser.utility.js', () => ({
  BrowserUtility: { open: jest.fn() },
}));
const { KnowledgeIndexService } = await import('../knowledge/knowledge-index/knowledge-index.service.js');
const { OctoMcpServer } = await import('../octo-mcp.server.js');
const { BackendUtility } = await import('../utilities/backend/backend.utility.js');
const { CredentialUtility } = await import('../utilities/credential/credential.utility.js');
const { TestDefinitionUtility } = await import('../utilities/test-helpers/test-definition.utility.js');

describe('Session leak UT', () => {
  const originalConfigHome = process.env.XDG_CONFIG_HOME;
  const session = `leak-check-${randomBytes(8).toString('hex')}`;
  let directory: string;
  let localProject: string;
  let remoteProject: string;
  let client: Client;

  const call = async (name: string, input: { [key: string]: unknown } = {}): Promise<string> => {
    const result = await client.callTool({ arguments: input, name });
    return (result.content as { text: string }[]).map(({ text }) => text).join('\n');
  };

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'octo-mcp-leak-'));
    process.env.XDG_CONFIG_HOME = join(directory, 'config');

    // Plant the session of the local environment, in the credentials file.
    await CredentialUtility.write('local', { botName: 'a-bot', expiresAt: Date.now() + 3_600_000, session });

    // Make a remote-state project of that environment, with an octo-build whose CLI prints what it ran.
    remoteProject = join(directory, 'remote');
    localProject = join(directory, 'local');
    for (const project of [remoteProject, localProject]) {
      await mkdir(join(project, 'src'), { recursive: true });
      await writeFile(
        join(project, 'src', 'index.ts'),
        '/**\n * A queue.\n *\n * @group Modules/Queue\n */\nexport class ShopQueueModule {}\n',
      );
    }
    await TestDefinitionUtility.write(remoteProject, {
      appId: 'shop',
      environment: 'local',
      organizationId: '123456789012',
      sessionId: 'a-session',
      statePath: '.octo',
      type: 'RemoteStateProvider',
    });
    await TestDefinitionUtility.write(localProject, { statePath: '.octo', type: 'LocalStateProvider' });
    const cliDirectory = join(remoteProject, 'node_modules', '@quadnix', 'octo-build');
    await mkdir(join(cliDirectory, 'dist'), { recursive: true });
    await writeFile(
      join(cliDirectory, 'package.json'),
      JSON.stringify({ bin: { octo: './dist/index.js' }, name: '@quadnix/octo-build', version: '0.2.2' }),
    );
    await writeFile(
      join(cliDirectory, 'dist', 'index.js'),
      "console.log('ran ' + process.argv.slice(2).join(' ')); process.exit(process.argv.includes('--fail') ? 1 : 0);",
    );

    // Stub the backend, whose every response carries the session where a real one might.
    const states = { data: { states: [{ commitId: 'a1b2c3' }] }, status: 200, statusText: 'OK' };
    jest.spyOn(BackendUtility, 'createStateManagementServiceClient').mockReturnValue({
      getAppLocks: async () => ({ data: { locks: [] }, status: 200, statusText: 'OK' }),
      getStates: async () => states,
    } as never);
    jest.spyOn(BackendUtility, 'createAccountServiceClient').mockReturnValue({
      claimBotSessionRequest: jest
        .fn<() => Promise<unknown>>()
        .mockResolvedValueOnce({ data: { message: 'Not approved' }, status: 409, statusText: 'Conflict' })
        .mockResolvedValue({ data: { botName: 'a-bot', expiresAt: Date.now() + 3_600_000, session }, status: 200 }),
      createBotSessionRequest: async () => ({
        data: { claimSecret: 'a-secret', expiresAt: Date.now() + 600_000, requestCode: 'ABCD-1234' },
        status: 200,
      }),
    } as never);

    // Connect a client to the server.
    client = new Client({ name: 'a-client', version: '0.0.0' }, { capabilities: {} });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const knowledge = new KnowledgeIndexService([
      {
        address: '/docs/reference/cli',
        collection: 'Guides',
        content: 'Every command.',
        names: [],
        summary: 'Every command.',
        title: 'CLI',
      },
    ]);
    await new OctoMcpServer('0.2.2', knowledge).mcpServer.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    process.env.XDG_CONFIG_HOME = originalConfigHome;
    await rm(directory, { force: true, recursive: true });
  });

  it('should never answer the session of an environment, from any tool', async () => {
    const answers = [
      // status
      await call('status', { projectDirectory: remoteProject }),
      await call('status', { projectDirectory: join(directory, 'missing') }),
      // read
      await call('read', { address: 'map', projectDirectory: remoteProject }),
      await call('read', { address: '/docs/reference/cli' }),
      await call('read', { address: 'run:last', projectDirectory: remoteProject }),
      // search
      await call('search', { collection: 'Archives', projectDirectory: remoteProject }),
      await call('search', { collection: 'Nothing' }),
      // index_modules
      await call('index_modules', { projectDirectory: remoteProject }),
      await call('index_modules', { projectDirectory: join(directory, 'missing') }),
      // run_octo
      await call('run_octo', { arguments: [], command: 'validate', projectDirectory: remoteProject }),
      await call('run_octo', { arguments: ['--fail'], command: 'validate', projectDirectory: remoteProject }),
      // show_graph
      await call('show_graph', { projectDirectory: remoteProject }),
      await call('show_graph', { projectDirectory: localProject }),
      // sign_in
      await call('sign_in', { environment: 'production' }),
      await call('sign_in', { environment: 'local' }),
      // finish_sign_in
      await call('finish_sign_in'),
      await call('finish_sign_in'),
      // sign_out
      await call('sign_out', { environment: 'local' }),
      await call('sign_out', { environment: 'local' }),
    ];

    expect(answers.every((answer) => answer.length > 0)).toBe(true);
    for (const answer of answers) {
      expect(answer).not.toContain(session);
    }
  }, 60_000);
});
