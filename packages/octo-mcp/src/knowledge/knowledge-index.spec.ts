import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type KnowledgeChunk, KnowledgeIndex } from './knowledge-index.js';

const chunk = (address: string, fields: Partial<KnowledgeChunk>): KnowledgeChunk => ({
  address,
  content: '',
  keywords: [],
  names: [],
  source: 'page',
  summary: '',
  title: address,
  ...fields,
});

describe('KnowledgeIndex UT', () => {
  describe('fromFile()', () => {
    it('should read the chunks of a knowledge file', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'octo-mcp-knowledge-'));
      const path = join(directory, 'knowledge.json');
      await writeFile(path, JSON.stringify({ chunks: [chunk('/docs/reference/cli', { title: 'CLI' })] }));

      expect(KnowledgeIndex.fromFile(path).read('/docs/reference/cli').chunk?.title).toBe('CLI');

      await rm(directory, { force: true, recursive: true });
    });
  });

  describe('splitName()', () => {
    it('should split a class name into its words', () => {
      expect(KnowledgeIndex.splitName('AwsDynamoDBGlobalServiceModule')).toBe('Aws Dynamo DB Global Service Module');
    });

    it('should split a Terraform type and a flag into their words', () => {
      expect(KnowledgeIndex.splitName('aws_cloudfront_distribution')).toBe('aws cloudfront distribution');
      expect(KnowledgeIndex.splitName('--allowDestroy')).toBe('allow Destroy');
    });
  });

  describe('read()', () => {
    const index = new KnowledgeIndex([
      chunk('/docs/techniques/schema', { title: 'Schema' }),
      chunk('/docs/techniques/schema#declaring-one', { title: 'Schema › Declaring one' }),
      chunk('/docs/techniques/schema-translation', { title: 'Another page' }),
    ]);

    it('should answer nothing at an address no chunk has', () => {
      expect(index.read('/docs/techniques/hooks')).toEqual({ children: [], chunk: undefined });
    });

    it('should answer a page with its sections, and not a page sharing its prefix', () => {
      const { children, chunk: page } = index.read('/docs/techniques/schema');

      expect(page?.title).toBe('Schema');
      expect(children.map(({ address }) => address)).toEqual(['/docs/techniques/schema#declaring-one']);
    });

    it('should answer a section alone', () => {
      expect(index.read('/docs/techniques/schema#declaring-one').children).toEqual([]);
    });
  });

  describe('search()', () => {
    it('should answer nothing for a query without a word', () => {
      expect(new KnowledgeIndex([chunk('/docs/reference/cli', { content: 'a' })]).search('? !', 5)).toEqual([]);
    });

    it('should rank a chunk titled with the words above one only mentioning them', () => {
      const index = new KnowledgeIndex([
        chunk('/docs/fundamentals/state', { content: 'The app lock is taken before apply.', title: 'State' }),
        chunk('/docs/reference/cli#lock', { content: 'Takes it.', title: 'CLI › The app lock' }),
      ]);

      expect(index.search('app lock', 5).map(({ address }) => address)).toEqual([
        '/docs/reference/cli#lock',
        '/docs/fundamentals/state',
      ]);
    });

    it('should find a name by the words in it', () => {
      const index = new KnowledgeIndex([
        chunk('/sdk/octo-aws-cdk/class/AwsS3StorageServiceModule', { names: ['AwsS3StorageServiceModule'] }),
      ]);

      expect(index.search('storage service', 5)).toHaveLength(1);
    });

    it('should find a word in another form', () => {
      const index = new KnowledgeIndex([chunk('/docs/techniques/schema', { content: 'Octo can translate schemas.' })]);

      expect(index.search('translations', 5)).toHaveLength(1);
    });
  });
});
