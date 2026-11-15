import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index.js';
import type { MapPage } from './page-reader.utility.js';

/**
 * A sidebar item as the site loaded it.
 */
export type SidebarItem = {
  id?: string;
  items?: SidebarItem[];
  label?: string;
  link?: { description?: string };
  type: string;
};

/**
 * Writes the map an agent reads first: each category, page and module with its description.
 */
export class MapWriterUtility {
  /**
   * The map of the pages in sidebar order, under their categories, then of the modules under the model each
   * implements. It refuses a page, category or module it has no description for.
   */
  static write(
    folders: { folder: string; items: SidebarItem[] }[],
    pages: Map<string, MapPage>,
    chunks: KnowledgeChunk[],
  ): string {
    const gaps: string[] = [];
    const pageLine = (folder: string, id: string): string => {
      const page = pages.get(`${folder}/${id}`);
      if (!page) {
        throw new Error(`Sidebar names "${folder}/${id}", which has no page!`);
      }
      if (!page.description) {
        gaps.push(`page ${page.address}: no description`);
      }
      return `- ${page.address} — ${page.title}: ${page.description}`;
    };

    // Map the pages in sidebar order, under their categories.
    const map = [
      "# Octo's docs",
      'Every page and module, with what it covers. `read` an address; a page lists its sections.',
    ];
    for (const { folder, items } of folders) {
      const topLevel = items.filter((item) => item.type === 'doc' && item.id).map((item) => pageLine(folder, item.id!));
      if (folder === 'architectures') {
        map.push('', '## Architectures', ...topLevel);
      } else if (topLevel.length > 0) {
        map.push('', ...topLevel);
      }
      for (const category of items.filter((item) => item.type === 'category')) {
        const nested = (category.items ?? []).find((item) => item.type !== 'doc');
        if (nested) {
          throw new Error(`Category "${category.label}" holds a ${nested.type}; the map lists pages only!`);
        }
        const docs = (category.items ?? []).filter((item) => item.id && pages.has(`${folder}/${item.id}`));
        if (docs.length === 0) {
          continue;
        }
        if (!category.link?.description) {
          gaps.push(`category ${category.label}: no description`);
        }
        const description = category.link?.description ? `: ${category.link.description}` : '';
        map.push('', `## ${category.label}${description}`, ...docs.map((item) => pageLine(folder, item.id!)));
      }
    }

    // Map the modules under the model each implements.
    const modules = chunks.filter((chunk) => chunk.source === 'module' && /Module$/.test(chunk.address));
    const models = [...new Set(modules.map((chunk) => chunk.title.split('/')[1]))].sort();
    map.push('', '## Modules', 'Every module `@quadnix/octo-aws-cdk` ships, under the model it implements.');
    for (const model of models) {
      map.push('', `### ${model}`);
      for (const chunk of modules.filter((module) => module.title.split('/')[1] === model)) {
        if (!chunk.summary) {
          gaps.push(`module ${chunk.address.split('/').pop()}: no description`);
        }
        map.push(`- ${chunk.address} — ${chunk.summary}`);
      }
    }

    if (gaps.length > 0) {
      throw new Error(`The map lacks these descriptions!\n${gaps.map((gap) => `  ${gap}`).join('\n')}`);
    }
    return map.join('\n');
  }
}
