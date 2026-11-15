import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { KnowledgeChunk } from '../../packages/octo-mcp/src/knowledge/knowledge-index.js';
import { MarkdownUtility } from './markdown.utility.js';

/**
 * A page the map lists: its address, its title, and its `description` front matter.
 */
export type MapPage = { address: string; description?: string; summary: string; title: string };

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
   * A page cut into its sections: what comes before the first `##`, then one chunk per `##` and `###` heading.
   */
  static chunkPage(content: string, address: string): KnowledgeChunk[] {
    const frontmatter = content.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
    const pageTitle = frontmatter.match(/^title:\s*(.+)$/m)?.[1]?.trim() ?? 'Untitled';
    const body = content.slice(content.match(/^---\n[\s\S]*?\n---\n/)?.[0].length ?? 0);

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
   * Every page under `folderDirectory` but those `exclude` matches: its chunks, and the page the map lists, by its
   * path under the site without an extension.
   */
  static read(
    folderDirectory: string,
    folder: string,
    route: string,
    exclude: RegExp,
  ): { chunks: KnowledgeChunk[]; pages: Map<string, MapPage> } {
    const chunks: KnowledgeChunk[] = [];
    const pages = new Map<string, MapPage>();
    const files = readdirSync(folderDirectory, { recursive: true })
      .map((file) => String(file))
      .filter((file) => /\.mdx?$/.test(file) && !exclude.test(file))
      .sort();
    for (const file of files) {
      const content = readFileSync(join(folderDirectory, file), 'utf8');
      const frontmatter = content.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
      const slug = frontmatter.match(/^slug:\s*(.+)$/m)?.[1]?.trim();
      const path = slug ? slug.replace(/^\/$/, '') : `/${file.replace(/\.mdx?$/, '')}`;
      const pageChunks = this.chunkPage(content, `${route}${path}`);
      chunks.push(...pageChunks);
      pages.set(`${folder}/${file.replace(/\.mdx?$/, '')}`, {
        address: `${route}${path}`,
        description: frontmatter
          .match(/^description:\s*(.+)$/m)?.[1]
          ?.trim()
          .replace(/^(['"])(.*)\1$/, '$2'),
        summary: pageChunks[0]?.summary ?? '',
        title: frontmatter.match(/^title:\s*(.+)$/m)?.[1]?.trim() ?? 'Untitled',
      });
    }
    return { chunks, pages };
  }
}
