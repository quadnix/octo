import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KnowledgeIndexService } from './knowledge-index.service.js';
import type { KnowledgeChunk } from './knowledge-index.type.js';

const chunk = (address: string, fields: Partial<KnowledgeChunk>): KnowledgeChunk => ({
  address,
  collection: 'Guides',
  content: '',
  names: [],
  summary: '',
  title: address,
  ...fields,
});

describe('KnowledgeIndexService UT', () => {
  describe('constructor()', () => {
    it('should count each collection and its divisions in the order given', () => {
      const index = new KnowledgeIndexService([
        chunk('/docs/introduction', { title: 'Introduction' }),
        chunk('/docs/fundamentals/models', { division: 'Fundamentals' }),
        chunk('/sdk/octo/class/AppLockError', { collection: 'Errors', division: 'Transaction' }),
        chunk('/docs/fundamentals/state', { division: 'Fundamentals' }),
      ]);

      expect(index.collections).toEqual([
        { divisions: [{ entries: 2, name: 'Fundamentals' }], entries: 3, name: 'Guides' },
        { divisions: [{ entries: 1, name: 'Transaction' }], entries: 1, name: 'Errors' },
      ]);
      expect(index.map).toContain('- Guides, 3 entries: Fundamentals 2\n- Errors, 1 entry: Transaction 1');
    });

    it('should answer the map it is given instead of one of its collections', () => {
      expect(new KnowledgeIndexService([chunk('run:1', { collection: 'Runs' })], '# The project').map).toBe(
        '# The project',
      );
    });
  });

  describe('fromFile()', () => {
    it('should read the chunks of a knowledge file', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'octo-mcp-knowledge-'));
      const path = join(directory, 'knowledge.json');
      await writeFile(path, JSON.stringify({ chunks: [chunk('/docs/reference/cli', { title: 'CLI' })] }));

      expect(KnowledgeIndexService.fromFile(path).read('/docs/reference/cli').chunk?.title).toBe('CLI');

      await rm(directory, { force: true, recursive: true });
    });
  });

  describe('tokenize()', () => {
    it('should keep a version, a hyphenated word and a Terraform type whole, in lower case', () => {
      expect(KnowledgeIndexService.tokenize('0.2.4: Zero-Cost aws_s3_bucket (--lockId).')).toEqual([
        '0.2.4',
        'zero-cost',
        'aws_s3_bucket',
        'lockid',
      ]);
    });
  });

  describe('lookup()', () => {
    const index = new KnowledgeIndexService([
      chunk('/docs/techniques/state-providers', { summary: 'Where Octo keeps state.', title: 'State Providers' }),
      chunk('/docs/fundamentals/state', { division: 'Fundamentals', title: 'State' }),
      chunk('/sdk/octo/class/AppLockError', { collection: 'Errors', names: ['AppLockError', 'appId'] }),
    ]);

    it('should answer nothing for a collection the index does not have', () => {
      expect(index.lookup('Kubernetes')).toBeUndefined();
    });

    it('should list every entry of a collection in its order without words', () => {
      expect(index.lookup('Guides')!.map(({ address }) => address)).toEqual([
        '/docs/techniques/state-providers',
        '/docs/fundamentals/state',
      ]);
    });

    it('should keep only the entries holding every word whole, in any case', () => {
      expect(index.lookup('Guides', 'state')!.map(({ address }) => address)).toEqual([
        '/docs/techniques/state-providers',
        '/docs/fundamentals/state',
      ]);
      expect(index.lookup('Guides', 'STATE keeps')!.map(({ address }) => address)).toEqual([
        '/docs/techniques/state-providers',
      ]);
      expect(index.lookup('Guides', 'stat')).toEqual([]);
    });

    it("should match a word in an entry's division and names", () => {
      expect(index.lookup('Guides', 'fundamentals')!.map(({ address }) => address)).toEqual([
        '/docs/fundamentals/state',
      ]);
      expect(index.lookup('Errors', 'appid')).toHaveLength(1);
    });

    it("should not match a word only an entry's content holds", () => {
      const withContent = new KnowledgeIndexService([chunk('/docs/a', { content: 'A bucket.' })]);

      expect(withContent.lookup('Guides', 'bucket')).toEqual([]);
    });
  });

  describe('read()', () => {
    const index = new KnowledgeIndexService([
      chunk('/docs/reference/changelog#024', { collection: 'Changelog', title: '0.2.4' }),
      chunk('/docs/techniques/schema', { title: 'Schema' }),
      chunk('/docs/techniques/schema-translation', { title: 'Another page' }),
    ]);

    it('should answer nothing at an address no chunk has', () => {
      expect(index.read('/docs/techniques/hooks')).toEqual({ children: [], chunk: undefined });
    });

    it('should answer the chunks under an address, and not a page sharing its prefix', () => {
      expect(index.read('/docs/reference/changelog').children.map(({ address }) => address)).toEqual([
        '/docs/reference/changelog#024',
      ]);
      expect(index.read('/docs/techniques/schema').children).toEqual([]);
    });

    it('should answer a chunk at its address', () => {
      expect(index.read('/docs/reference/changelog#024').chunk?.title).toBe('0.2.4');
    });
  });
});
