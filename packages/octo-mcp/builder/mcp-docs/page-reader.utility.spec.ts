import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { McpSourceFile } from '../mcp-source.type.js';
import { PageReaderUtility } from './page-reader.utility.js';

describe('PageReaderUtility UT', () => {
  describe('read()', () => {
    let siteDirectory: string;

    const page = (id: string, description = `About ${id}.`): McpSourceFile['folders'][number]['pages'][number] => ({
      description,
      id,
      permalink: `/docs/${id}/`,
      source: `${id.replace(/\//g, '-')}.mdx`,
      title: id.toUpperCase(),
    });

    beforeEach(async () => {
      siteDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-site-'));
      for (const name of ['a', 'b', 'contributions-c']) {
        await writeFile(join(siteDirectory, `${name}.mdx`), `---\ntitle: ${name}\n---\n\nBody of ${name}.\n`);
      }
    });

    afterEach(async () => {
      await rm(siteDirectory, { force: true, recursive: true });
    });

    it('should refuse a page in no sidebar', () => {
      const folder = { id: 'default', pages: [page('a'), page('b')], sidebars: { docs: [{ id: 'a', type: 'doc' }] } };

      expect(() =>
        PageReaderUtility.read(siteDirectory, folder, { collection: 'Guides', include: () => true }),
      ).toThrow('These pages are in no sidebar!\n  b.mdx');
    });

    it('should refuse a page without a description', () => {
      const folder = { id: 'default', pages: [page('a', '')], sidebars: { docs: [{ id: 'a', type: 'doc' }] } };

      expect(() =>
        PageReaderUtility.read(siteDirectory, folder, { collection: 'Guides', include: () => true }),
      ).toThrow('Page "a.mdx" has no description!');
    });

    it('should refuse a category holding a category', () => {
      const sidebars = {
        docs: [{ items: [{ items: [], label: 'Inner', type: 'category' }], label: 'Outer', type: 'category' }],
      };
      const folder = { id: 'default', pages: [], sidebars };

      expect(() =>
        PageReaderUtility.read(siteDirectory, folder, { collection: 'Guides', include: () => true }),
      ).toThrow('Category "Outer" holds a category; a collection divides into pages only!');
    });

    it('should read each page whole in sidebar order, divided by its category, but those excluded', () => {
      const folder = {
        id: 'default',
        pages: [page('a'), page('b'), page('contributions/c')],
        sidebars: {
          docs: [
            { id: 'b', type: 'doc' },
            {
              items: [
                { id: 'a', type: 'doc' },
                { id: 'contributions/c', type: 'doc' },
              ],
              label: 'Reference',
              type: 'category',
            },
          ],
        },
      };

      const chunks = PageReaderUtility.read(siteDirectory, folder, {
        collection: 'Guides',
        include: (id) => !id.startsWith('contributions/'),
      });

      expect(chunks).toEqual([
        {
          address: '/docs/b',
          collection: 'Guides',
          content: 'Body of b.',
          names: [],
          summary: 'About b.',
          title: 'B',
        },
        {
          address: '/docs/a',
          collection: 'Guides',
          content: 'Body of a.',
          division: 'Reference',
          names: [],
          summary: 'About a.',
          title: 'A',
        },
      ]);
    });
  });

  describe('readBody()', () => {
    it('should drop the front matter and the import lines outside a code fence', () => {
      expect(
        PageReaderUtility.readBody(
          "---\ntitle: A\n---\n\nimport Tabs from '@theme/Tabs';\n\n## Example\n\n```ts\nimport x from 'y';\n```\n",
        ),
      ).toBe("## Example\n\n```ts\nimport x from 'y';\n```");
    });
  });
});
