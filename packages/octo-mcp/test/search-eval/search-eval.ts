import type { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import type { KnowledgeFile } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';

/**
 * One lookup by an entry's own name, and the address that must come back: a declaration by its name, a page by its
 * full title, a changelog version by its version.
 */
export type SearchEvalQuery = { address: string; collection: string; group: SearchEvalGroup; words: string };

/**
 * What an entry is: an SDK declaration, a docs page, or a changelog version.
 */
export type SearchEvalGroup = 'declaration' | 'page' | 'version';

/**
 * How lookup did on one group: how many entries it looked up, and the share that came back.
 */
export type SearchEvalScore = { entries: number; found: number };

/**
 * The own-name check: every entry the build ships must come back when its collection is looked up by its own name.
 * It runs offline, with no model, and must score 100%.
 */
export class SearchEval {
  /**
   * @param knowledge The index of the shipped docs.
   * @param knowledgeFile The same docs, as the build wrote them.
   */
  constructor(
    private readonly knowledge: KnowledgeIndexService,
    private readonly knowledgeFile: KnowledgeFile,
  ) {}

  /**
   * Every lookup, one per entry of the shipped docs.
   */
  queries(): SearchEvalQuery[] {
    return this.knowledgeFile.chunks.map(({ address, collection, title }) => ({
      address,
      collection,
      group: address.startsWith('/sdk/') ? 'declaration' : collection === 'Changelog' ? 'version' : 'page',
      words: title,
    }));
  }

  /**
   * Each group's score, and every lookup its address did not come back from.
   */
  score(queries: SearchEvalQuery[]): {
    groups: { [group in SearchEvalGroup]?: SearchEvalScore };
    misses: SearchEvalQuery[];
  } {
    const groups: { [group in SearchEvalGroup]?: SearchEvalScore } = {};
    const misses: SearchEvalQuery[] = [];
    for (const group of [...new Set(queries.map((query) => query.group))].sort()) {
      const ofGroup = queries.filter((query) => query.group === group);
      let found = 0;
      for (const query of ofGroup) {
        const entries = this.knowledge.lookup(query.collection, query.words) ?? [];
        if (entries.some(({ address }) => address === query.address)) {
          found++;
        } else {
          misses.push(query);
        }
      }
      groups[group] = { entries: ofGroup.length, found: Number((found / ofGroup.length).toFixed(3)) };
    }
    return { groups, misses };
  }
}
