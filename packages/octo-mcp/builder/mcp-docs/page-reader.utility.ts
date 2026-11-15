import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index.js';
import type { McpSourceFile } from '../mcp-source.type.js';
import { MarkdownUtility } from './markdown.utility.js';

/**
 * A page the map lists: its address, its title, and its `description` front matter.
 */
export type MapPage = { address: string; description?: string; title: string };

/**
 * Reads the docs site's pages, each cut into its sections.
 */
export class PageReaderUtility {
  /**
   * The anchor Docusaurus gives a heading: its `{#id}`, else its text in lower case without punctuation.
   */
  static anchorHeading(heading: string): { id: string; text: string } {
    const explicit = heading.match(/\s*\{#([\w-]+)\}\s*$/);
    const text = heading.replace(/\s*\{#[\w-]+\}\s*$/, '').trim();
    const id =
      explicit?.[1] ??
      text
        .replace(/`/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .trim()
        .replace(/\s/g, '-');
    return { id, text: text.replace(/`/g, '') };
  }

  /**
   * A page's markdown cut into its sections: what comes before the first `##`, then one chunk per `##` and `###`
   * heading. `body` is the page without its front matter.
   */
  static chunkPage(body: string, address: string, pageTitle: string): KnowledgeChunk[] {
    // Cut the body at every `##` and `###` heading outside a code fence.
    const sections: { headings: string[]; id?: string; lines: string[] }[] = [{ headings: [], lines: [] }];
    let h2: string | undefined;
    let inFence = false;
    for (const line of body.split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
      }
      const heading = inFence ? null : line.match(/^(##|###) (.+)$/);
      if (heading) {
        const { id, text } = this.anchorHeading(heading[2]);
        if (heading[1] === '##') {
          h2 = text;
        }
        sections.push({ headings: heading[1] === '##' || !h2 ? [text] : [h2, text], id, lines: [line] });
        continue;
      }
      if (!inFence && /^import .* from '.*';?$/.test(line)) {
        continue;
      }
      sections[sections.length - 1].lines.push(line);
    }

    return sections
      .map(({ headings, id, lines }) => ({ headings, id, text: lines.join('\n').trim() }))
      .filter(({ text }) => text !== '')
      .map(({ headings, id, text }) => ({
        address: id ? `${address}#${id}` : address,
        content: text,
        keywords: [],
        names: [...new Set(MarkdownUtility.collectNames(text))],
        source: 'page',
        summary: MarkdownUtility.summarize(text),
        title: [pageTitle, ...headings].join(' › '),
      }));
  }

  /**
   * The pages of one docs folder as the site loaded them, but those whose id `exclude` matches: their chunks, and the
   * page the map lists, by its id.
   */
  static read(
    siteDirectory: string,
    folder: McpSourceFile['folders'][number],
    exclude: RegExp,
  ): { chunks: KnowledgeChunk[]; pages: Map<string, MapPage> } {
    const chunks: KnowledgeChunk[] = [];
    const pages = new Map<string, MapPage>();
    for (const page of [...folder.pages]
      .filter(({ id }) => !exclude.test(id))
      .sort((a, b) => a.source.localeCompare(b.source))) {
      const content = readFileSync(join(siteDirectory, page.source), 'utf8');
      const body = content.slice(content.match(/^---\n[\s\S]*?\n---\n/)?.[0].length ?? 0);
      chunks.push(...this.chunkPage(body, page.permalink.replace(/\/$/, ''), page.title));
      pages.set(page.id, {
        address: page.permalink.replace(/\/$/, ''),
        description: page.description,
        title: page.title,
      });
    }
    return { chunks, pages };
  }
}
