import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';
import type { McpSourceFile } from '../mcp-source.type.js';

/**
 * A sidebar item as the site loaded it.
 */
export type SidebarItem = {
  id?: string;
  items?: SidebarItem[];
  label?: string;
  type: string;
};

/**
 * Reads the docs site's pages, one chunk each.
 */
export class PageReaderUtility {
  /**
   * The pages of one docs folder as the site loaded them, those whose id `include` accepts, each one chunk in
   * `collection`, in sidebar order, divided by its sidebar category unless `undivided`. It refuses a page in no
   * sidebar, a page without a description, and a category holding anything but pages.
   */
  static read(
    siteDirectory: string,
    folder: McpSourceFile['folders'][number],
    {
      collection,
      include,
      undivided = false,
    }: { collection: string; include: (id: string) => boolean; undivided?: boolean },
  ): KnowledgeChunk[] {
    // Place each page the sidebars list in its category.
    const placed: { division?: string; id: string }[] = [];
    for (const item of Object.values(folder.sidebars).flat() as SidebarItem[]) {
      if (item.type === 'doc') {
        placed.push({ id: item.id! });
        continue;
      }
      if (item.type !== 'category') {
        throw new Error(`A sidebar holds a ${item.type}; a collection holds pages and categories only!`);
      }
      for (const child of item.items ?? []) {
        if (child.type !== 'doc') {
          throw new Error(`Category "${item.label}" holds a ${child.type}; a collection divides into pages only!`);
        }
        placed.push({ division: item.label, id: child.id! });
      }
    }

    // Refuse a page in no sidebar.
    const pages = new Map(folder.pages.filter(({ id }) => include(id)).map((page) => [page.id, page]));
    const placedIds = new Set(placed.map(({ id }) => id));
    const unplaced = [...pages.values()].filter(({ id }) => !placedIds.has(id));
    if (unplaced.length > 0) {
      throw new Error(`These pages are in no sidebar!\n${unplaced.map(({ source }) => `  ${source}`).join('\n')}`);
    }

    // Read each page in sidebar order.
    return placed
      .filter(({ id }) => include(id))
      .map(({ division, id }) => {
        const page = pages.get(id);
        if (!page) {
          throw new Error(`Sidebar names "${folder.id}/${id}", which has no page!`);
        }
        if (!page.description) {
          throw new Error(`Page "${page.source}" has no description!`);
        }
        return {
          address: page.permalink.replace(/\/$/, ''),
          collection,
          content: this.readBody(readFileSync(join(siteDirectory, page.source), 'utf8')),
          ...(division && !undivided ? { division } : {}),
          names: [],
          summary: page.description,
          title: page.title,
        };
      });
  }

  /**
   * A page's markdown without its front matter, and without the MDX `import` lines outside a code fence.
   */
  static readBody(markdown: string): string {
    const body = markdown.slice(markdown.match(/^---\n[\s\S]*?\n---\n/)?.[0].length ?? 0);
    let inFence = false;
    return body
      .split('\n')
      .filter((line) => {
        if (/^\s*(```|~~~)/.test(line)) {
          inFence = !inFence;
        }
        return inFence || !/^import .* from '.*';?$/.test(line);
      })
      .join('\n')
      .trim();
  }
}
