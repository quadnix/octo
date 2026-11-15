import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index.js';
import { MapWriterUtility, type SidebarItem } from './map-writer.utility.js';
import type { MapPage } from './page-reader.utility.js';

const module = (name: string, model: string, summary: string): KnowledgeChunk => ({
  address: `/sdk/octo-aws-cdk/class/${name}`,
  content: '',
  keywords: [],
  names: [name],
  source: 'module',
  summary,
  title: `Modules/${model}/${name} › ${name}`,
});

describe('MapWriterUtility UT', () => {
  describe('write()', () => {
    const pages = new Map<string, MapPage>([
      ['default/intro', { address: '/docs/intro', description: 'What Octo is.', title: 'Introduction' }],
      ['default/cli', { address: '/docs/reference/cli', description: 'Every command.', title: 'CLI' }],
    ]);
    const items: SidebarItem[] = [
      { id: 'intro', type: 'doc' },
      {
        items: [{ id: 'cli', type: 'doc' }],
        label: 'Reference',
        link: { description: 'Look things up.' },
        type: 'category',
      },
    ];

    it('should refuse a sidebar naming a page that does not exist', () => {
      expect(() =>
        MapWriterUtility.write([{ folder: 'default', items: [{ id: 'gone', type: 'doc' }] }], pages, []),
      ).toThrow('Sidebar names "default/gone", which has no page!');
    });

    it('should refuse a category nesting another category', () => {
      const nested: SidebarItem[] = [
        { items: [{ items: [], label: 'Inner', type: 'category' }], label: 'Outer', type: 'category' },
      ];

      expect(() => MapWriterUtility.write([{ folder: 'default', items: nested }], pages, [])).toThrow(
        'Category "Outer" holds a category; the map lists pages only!',
      );
    });

    it('should refuse every page, category and module without a description, all at once', () => {
      const undescribed = new Map(pages).set('default/intro', { address: '/docs/intro', title: 'Introduction' });
      const bare: SidebarItem[] = [items[0], { ...items[1], link: undefined }];

      expect(() =>
        MapWriterUtility.write([{ folder: 'default', items: bare }], undescribed, [
          module('AwsXModule', 'Service', ''),
        ]),
      ).toThrow(
        'The map lacks these descriptions!\n  page /docs/intro: no description\n  category Reference: no description\n' +
          '  module AwsXModule: no description',
      );
    });

    it('should list the pages in sidebar order under their categories, then the modules under their model', () => {
      const map = MapWriterUtility.write([{ folder: 'default', items }], pages, [
        module('AwsS3StorageServiceModule', 'Service', 'A private bucket.'),
      ]);

      expect(map.split('\n')).toEqual([
        "# Octo's docs",
        'Every page and module, with what it covers. `read` an address; a page lists its sections.',
        '',
        '- /docs/intro — Introduction: What Octo is.',
        '',
        '## Reference: Look things up.',
        '- /docs/reference/cli — CLI: Every command.',
        '',
        '## Modules',
        'Every module `@quadnix/octo-aws-cdk` ships, under the model it implements.',
        '',
        '### Service',
        '- /sdk/octo-aws-cdk/class/AwsS3StorageServiceModule — A private bucket.',
      ]);
    });
  });
});
