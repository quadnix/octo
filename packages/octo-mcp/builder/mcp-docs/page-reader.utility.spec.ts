import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PageReaderUtility } from './page-reader.utility.js';

describe('PageReaderUtility UT', () => {
  describe('anchorHeading()', () => {
    it('should answer an explicit id', () => {
      expect(PageReaderUtility.anchorHeading('Taking the lock {#the-app-lock}')).toEqual({
        id: 'the-app-lock',
        text: 'Taking the lock',
      });
    });

    it('should answer the text in lower case without punctuation, code or links', () => {
      expect(PageReaderUtility.anchorHeading('What `octo lock` does, and [why](/docs/x)?')).toEqual({
        id: 'what-octo-lock-does-and-why',
        text: 'What octo lock does, and [why](/docs/x)?',
      });
    });
  });

  describe('chunkPage()', () => {
    it('should cut a page at every ## and ### heading, under its ## heading', () => {
      const chunks = PageReaderUtility.chunkPage(
        'Intro.\n\n## Locking\n\nA lock.\n\n### Releasing it\n\nUnlock.\n',
        '/docs/reference/cli',
        'CLI',
      );

      expect(chunks.map(({ address, title }) => [address, title])).toEqual([
        ['/docs/reference/cli', 'CLI'],
        ['/docs/reference/cli#locking', 'CLI › Locking'],
        ['/docs/reference/cli#releasing-it', 'CLI › Locking › Releasing it'],
      ]);
    });

    it('should not cut at a heading inside a code fence, and should drop import lines', () => {
      const chunks = PageReaderUtility.chunkPage(
        "import Tabs from '@theme/Tabs';\n\n## Example\n\n```md\n## Not a heading\n```\n",
        '/docs/page',
        'Page',
      );

      expect(chunks.map(({ address }) => address)).toEqual(['/docs/page#example']);
      expect(chunks[0].content).toContain('## Not a heading');
    });

    it("should keep each section's names and first sentence", () => {
      const [chunk] = PageReaderUtility.chunkPage('Use `AppLockError` here. Then more.', '/docs/page', 'Page');

      expect(chunk).toMatchObject({ names: ['AppLockError'], source: 'page', summary: 'Use `AppLockError` here.' });
    });
  });

  describe('read()', () => {
    it('should read each page the site loaded at its permalink, but those excluded', async () => {
      const siteDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-site-'));
      await writeFile(join(siteDirectory, 'a.mdx'), '---\ntitle: A\n---\n\nBody of A.\n');
      await writeFile(join(siteDirectory, 'b.mdx'), '---\ntitle: B\n---\n\nBody of B.\n');
      const folder = {
        id: 'default',
        pages: [
          { description: 'About A.', id: 'a', permalink: '/docs/a/', source: 'a.mdx', title: 'A' },
          { description: 'About B.', id: 'contributions/b', permalink: '/docs/b', source: 'b.mdx', title: 'B' },
        ],
        sidebars: {},
      };

      const { chunks, pages } = PageReaderUtility.read(siteDirectory, folder, /^contributions\//);

      expect(chunks).toEqual([expect.objectContaining({ address: '/docs/a', content: 'Body of A.', title: 'A' })]);
      expect([...pages]).toEqual([['a', { address: '/docs/a', description: 'About A.', title: 'A' }]]);

      await rm(siteDirectory, { force: true, recursive: true });
    });
  });
});
