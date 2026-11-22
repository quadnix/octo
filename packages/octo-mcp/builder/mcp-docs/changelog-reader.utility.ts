import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';
import type { McpSourceFile } from '../mcp-source.type.js';
import { PageReaderUtility } from './page-reader.utility.js';

/**
 * Reads the changelog page, one chunk per version.
 */
export class ChangelogReaderUtility {
  /**
   * One chunk in `collection` per `##` section of the changelog page, in the page's order, each at the anchor the
   * site built for its heading. `html` is the page as the site built it. It refuses a page whose built headings are
   * not its own.
   */
  static read(
    siteDirectory: string,
    page: McpSourceFile['folders'][number]['pages'][number],
    html: string,
    collection: string,
  ): KnowledgeChunk[] {
    // Cut the page at every `##` heading outside a code fence.
    const sections: { heading: string; lines: string[] }[] = [];
    let inFence = false;
    for (const line of PageReaderUtility.readBody(readFileSync(join(siteDirectory, page.source), 'utf8')).split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
      }
      const heading = inFence ? null : line.match(/^## (.+)$/);
      if (heading) {
        sections.push({ heading: heading[1].trim(), lines: [line] });
      } else if (sections.length > 0) {
        sections[sections.length - 1].lines.push(line);
      }
    }

    // Address each section by the anchor the site built for it.
    const builtHeadings = this.readBuiltHeadings(html);
    if (builtHeadings.map(({ text }) => text).join('\n') !== sections.map(({ heading }) => heading).join('\n')) {
      throw new Error(`The site built other headings for "${page.source}" than it holds!`);
    }
    const address = page.permalink.replace(/\/$/, '');
    return sections.map(({ heading, lines }, i) => ({
      address: `${address}#${builtHeadings[i].id}`,
      collection,
      content: lines.join('\n').trim(),
      names: [],
      summary: '',
      title: heading,
    }));
  }

  /**
   * The id and text of each `<h2>` of a page the site built, in order.
   */
  static readBuiltHeadings(html: string): { id: string; text: string }[] {
    return [...html.matchAll(/<h2\b[^>]*\bid="([^"]+)"[^>]*>([^<]*)/g)].map(([, id, text]) => ({
      id,
      text: text.trim(),
    }));
  }
}
