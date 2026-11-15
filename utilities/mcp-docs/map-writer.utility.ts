import type { KnowledgeChunk } from '../../packages/octo-mcp/src/knowledge/knowledge-index.js';
import type { MapPage } from './page-reader.utility.js';
import type { SidebarItem } from './sidebar-reader.utility.js';

/**
 * Writes the map an agent reads first: each category, page and module with its description.
 */
export class MapWriterUtility {
  /**
   * The opening a module's first sentence must not be: it says which model the module implements, not what it
   * gives its user.
   */
  static readonly BOILERPLATE_PATTERN = /\bimplementation for the\b/;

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
      return `- ${page.address} — ${page.title}: ${page.description ?? page.summary}`;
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
        const docs = (category.items ?? []).filter(
          (item) => item.type === 'doc' && item.id && pages.has(`${folder}/${item.id}`),
        );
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
        if (this.BOILERPLATE_PATTERN.test(chunk.summary)) {
          gaps.push(`module ${chunk.address.split('/').pop()}: first sentence names its model, not what it gives`);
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
