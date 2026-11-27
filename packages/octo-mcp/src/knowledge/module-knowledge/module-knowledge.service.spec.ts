import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { ModuleKnowledgeService } from './module-knowledge.service.js';

const MODULE_PATH = 'src/modules/shop-queue/shop-queue.module.ts';

const FILES: { [path: string]: string } = {
  [MODULE_PATH]: `
declare function Schema<T>(value?: T): T;

/**
 * Gives the shop a queue for its orders.
 *
 * @group Modules/Queue/ShopQueue
 * @cost Billed per million requests.
 */
export class ShopQueueModule {
  /** Names the queue. */
  queueName = 'orders';
  /** Caps the batch. */
  batchSize = Schema<number>(5);
  /** Names the topic. */
  topicName = Schema<string>();
}

/** Retries a message. */
export class QueueRetry {}
`,
  'node_modules/@acme/octo-cache/index.js': 'export class AcmeCache {}\n',
  'node_modules/@acme/octo-cache/package.json': JSON.stringify({
    dependencies: { '@quadnix/octo': '~0.2.2' },
    main: 'index.js',
    name: '@acme/octo-cache',
    version: '2.0.0',
  }),
  'node_modules/@acme/octo-queue/index.d.ts': `
/**
 * Gives an app a queue.
 *
 * @group Modules/Queue/AcmeQueue
 */
export declare class AcmeQueueModule {}
`,
  'node_modules/@acme/octo-queue/package.json': JSON.stringify({
    name: '@acme/octo-queue',
    peerDependencies: { '@quadnix/octo': '~0.2.2' },
    types: 'index.d.ts',
    version: '1.0.0',
  }),
  'node_modules/@quadnix/octo-aws-cdk/index.d.ts': '/** @group Modules */\nexport declare class AwsModule {}\n',
  'node_modules/@quadnix/octo-aws-cdk/package.json': JSON.stringify({
    dependencies: { '@quadnix/octo': '~0.2.2' },
    name: '@quadnix/octo-aws-cdk',
    types: 'index.d.ts',
    version: '0.2.3',
  }),
  'node_modules/left-pad/package.json': JSON.stringify({ name: 'left-pad', version: '1.3.0' }),
  'package.json': JSON.stringify({
    dependencies: { '@acme/octo-cache': '2.0.0', '@acme/octo-queue': '1.0.0', '@quadnix/octo-aws-cdk': '~0.2.3' },
    devDependencies: { 'left-pad': '1.3.0' },
    name: 'shop',
    version: '0.0.1',
  }),
  'src/index.ts': "export { QueueRetry, ShopQueueModule } from './modules/shop-queue/shop-queue.module.js';\n",
  'tsconfig.json': JSON.stringify({
    compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, target: 'ES2022' },
    include: ['src'],
  }),
};

describe('ModuleKnowledgeService UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-module-knowledge-'));
    await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });
    for (const [path, content] of Object.entries(FILES)) {
      await mkdir(dirname(join(projectDirectory, path)), { recursive: true });
      await writeFile(join(projectDirectory, path), content);
    }
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('describe()', () => {
    it('should say the code is not read yet, and which tool reads it', async () => {
      expect(await new ModuleKnowledgeService().describe(projectDirectory)).toEqual({
        chunks: [],
        map: [
          '## Code: modules and libraries',
          "Not read in this server's life yet; `index_modules` reads them, and changes nothing.",
        ],
      });
    });

    it('should say when the code was indexed, and that no source changed since', async () => {
      const modules = new ModuleKnowledgeService();
      await modules.index(projectDirectory);

      const { chunks, map } = await modules.describe(projectDirectory);

      expect(chunks).toHaveLength(3);
      expect(map[1]).toMatch(/^Indexed .+, in this server's life, from src\/index\.ts, @acme\/octo-queue@1\.0\.0\.$/);
      expect(map.slice(2)).toEqual([
        'Not read: @acme/octo-cache@2.0.0 has no types TypeScript reads.',
        'No source changed since.',
        '- Project Modules, 2 entries',
        '- Project Ungrouped, 1 entry',
        '`search` these with `projectDirectory`.',
      ]);
    }, 30_000);

    it('should name each source file and library changed since the code was indexed', async () => {
      const modules = new ModuleKnowledgeService();
      await modules.index(projectDirectory);
      await appendFile(join(projectDirectory, MODULE_PATH), '\nexport class QueueDrain {}\n');
      await writeFile(
        join(projectDirectory, 'node_modules/@acme/octo-queue/package.json'),
        JSON.stringify({ ...JSON.parse(FILES['node_modules/@acme/octo-queue/package.json']), version: '1.1.0' }),
      );

      const { map } = await modules.describe(projectDirectory);

      expect(map).toContain(
        `Changed since: ${MODULE_PATH}, @acme/octo-queue (1.0.0 → 1.1.0). \`index_modules\` reads them again, and changes nothing.`,
      );
    }, 30_000);
  });

  describe('index()', () => {
    it("should chunk the project's code by file and each library by name, in the collections their groups name", async () => {
      const { chunks, read, unread } = await new ModuleKnowledgeService().index(projectDirectory);

      expect(chunks.map(({ address, collection, division }) => [address, collection, division])).toEqual([
        ['package:@acme/octo-queue#AcmeQueueModule', 'Project Modules', 'Queue/AcmeQueue'],
        [`project:${MODULE_PATH}#ShopQueueModule`, 'Project Modules', 'Queue/ShopQueue'],
        [`project:${MODULE_PATH}#QueueRetry`, 'Project Ungrouped', undefined],
      ]);
      expect(chunks[1]).toMatchObject({ summary: 'Gives the shop a queue for its orders.', title: 'ShopQueueModule' });
      expect(chunks[1].content).toContain('**Cost:** Billed per million requests.');
      expect(chunks[1].content).toMatch(/batchSize[^\n]*= 5\b/);
      expect(chunks[1].content).not.toMatch(/topicName[^\n]*=/);
      expect(read).toEqual(['src/index.ts', '@acme/octo-queue@1.0.0']);
      expect(unread).toEqual(['@acme/octo-cache@2.0.0 has no types TypeScript reads']);
    }, 30_000);

    it('should say the project has no src/index.ts when it has none', async () => {
      await rm(join(projectDirectory, 'src', 'index.ts'));

      const { read, unread } = await new ModuleKnowledgeService().index(projectDirectory);

      expect(read).toEqual(['@acme/octo-queue@1.0.0']);
      expect(unread[0]).toBe('the project has no src/index.ts');
    }, 30_000);
  });

  describe('isIndexed()', () => {
    it("should say whether the project's code was read in this server's life", async () => {
      const modules = new ModuleKnowledgeService();
      expect(modules.isIndexed(projectDirectory)).toBe(false);

      await modules.index(projectDirectory);

      expect(modules.isIndexed(projectDirectory)).toBe(true);
    }, 30_000);
  });
});
