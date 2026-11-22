import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChangelogReaderUtility } from './changelog-reader.utility.js';

const PAGE = {
  description: 'What changed in each release.',
  id: 'reference/changelog',
  permalink: '/docs/reference/changelog',
  source: 'changelog.mdx',
  title: 'Changelog',
};

const MARKDOWN =
  '---\ntitle: Changelog\n---\n\nEvery release.\n\n## 0.2.4\n\n### What changed\n\n- Node 20.\n\n' +
  '```md\n## Not a version\n```\n\n## 0.2.3\n\n- First.\n';

const HTML =
  '<h2 class="anchor" id="024">0.2.4<a href="#024" class="hash-link">​</a></h2><h3 id="what-changed">What changed</h3>' +
  '<h2 class="anchor" id="023">0.2.3<a href="#023" class="hash-link">​</a></h2>';

describe('ChangelogReaderUtility UT', () => {
  let siteDirectory: string;

  beforeAll(async () => {
    siteDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-changelog-'));
    await writeFile(join(siteDirectory, 'changelog.mdx'), MARKDOWN);
  });

  afterAll(async () => {
    await rm(siteDirectory, { force: true, recursive: true });
  });

  describe('read()', () => {
    it('should refuse a page whose built headings are not its own', () => {
      expect(() => ChangelogReaderUtility.read(siteDirectory, PAGE, '<h2 id="024">0.2.4</h2>', 'Changelog')).toThrow(
        'The site built other headings for "changelog.mdx" than it holds!',
      );
    });

    it('should cut one chunk per version at the anchor the site built, in page order', () => {
      const chunks = ChangelogReaderUtility.read(siteDirectory, PAGE, HTML, 'Changelog');

      expect(chunks.map(({ address, collection, title }) => [address, collection, title])).toEqual([
        ['/docs/reference/changelog#024', 'Changelog', '0.2.4'],
        ['/docs/reference/changelog#023', 'Changelog', '0.2.3'],
      ]);
      expect(chunks[0].content).toBe('## 0.2.4\n\n### What changed\n\n- Node 20.\n\n```md\n## Not a version\n```');
    });
  });

  describe('readBuiltHeadings()', () => {
    it('should answer the id and text of each h2, in order', () => {
      expect(ChangelogReaderUtility.readBuiltHeadings(HTML)).toEqual([
        { id: '024', text: '0.2.4' },
        { id: '023', text: '0.2.3' },
      ]);
    });
  });
});
