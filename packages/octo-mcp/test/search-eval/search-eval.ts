import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { KnowledgeFile, KnowledgeIndex } from '../../src/knowledge/knowledge-index.js';

/**
 * One query an agent sends `search`, and the addresses that answer it, any one of which is enough.
 */
export type SearchEvalQuery = { addresses: string[]; group: SearchEvalGroup; query: string };

/**
 * What a query is: a class by its name, an input by its class and name, a CLI flag, or an error as `run:last`
 * records it (`AppLockError: App is locked!`) or as a user pastes its message alone.
 */
export type SearchEvalGroup = 'class' | 'error' | 'flag' | 'member' | 'message';

/**
 * How `search` did on one group: the share of queries answered in the top three, and the mean reciprocal rank.
 */
export type SearchEvalScore = { queries: number; reciprocalRank: number; top3: number };

/**
 * The search eval: queries an agent sends for an exact name or message, scored on where the first address
 * answering each ranks. A name is answered by its own declaration; an error, with its class or as its message
 * alone, by its class or by any chunk naming the class. It runs offline, with no model.
 */
export class SearchEval {
  /**
   * How many hits each query is scored on.
   */
  static readonly LIMIT = 8;

  /**
   * The source folders whose thrown messages make the error queries.
   */
  static readonly SOURCE_DIRECTORIES = ['octo', 'octo-aws-cdk', 'octo-build', 'octo-event-listeners'].map((name) =>
    join('packages', name, 'src'),
  );

  /**
   * @param knowledge The index of the shipped docs.
   * @param knowledgeFile The same docs, as the build wrote them.
   * @param rootDirectory The repository, whose sources hold each error's message.
   */
  constructor(
    private readonly knowledge: KnowledgeIndex,
    private readonly knowledgeFile: KnowledgeFile,
    private readonly rootDirectory: string,
  ) {}

  /**
   * Every query, derived from the shipped docs and from the messages our sources throw.
   */
  queries(): SearchEvalQuery[] {
    const queries: SearchEvalQuery[] = [];
    const classAddresses = new Map<string, string>();

    // A class by its name, and each of its members by the class and the member.
    for (const { address, source } of this.knowledgeFile.chunks) {
      const match = address.match(/\/class\/(\w+)(?:#(\w+))?$/);
      if (!match || !['module', 'sdk'].includes(source)) {
        continue;
      }
      const [, className, member] = match;
      if (member) {
        queries.push({ addresses: [address], group: 'member', query: `${className} ${member}` });
      } else {
        classAddresses.set(className, address);
        queries.push({ addresses: [address], group: 'class', query: className });
      }
    }

    // A CLI flag, answered by any section of the CLI reference naming it.
    const flagAddresses = new Map<string, string[]>();
    for (const { address, content } of this.knowledgeFile.chunks.filter(({ address }) =>
      address.startsWith('/docs/reference/cli#'),
    )) {
      for (const [, flag] of content.matchAll(/`(--\w+)`/g)) {
        flagAddresses.set(flag, [...new Set([...(flagAddresses.get(flag) ?? []), address])]);
      }
    }
    for (const [flag, addresses] of flagAddresses) {
      queries.push({ addresses, group: 'flag', query: flag });
    }

    // An error, as the journal records it and as its message alone.
    const seen = new Set<string>();
    for (const file of SearchEval.SOURCE_DIRECTORIES.flatMap((directory) => this.sourceFiles(directory))) {
      const source = readFileSync(file, 'utf8');
      for (const [, className, message] of source.matchAll(/throw new (\w+Error)\(\s*['"`]([^'"`$]{8,}[!.?])['"`]/g)) {
        const address = classAddresses.get(className);
        if (!address || seen.has(`${className}:${message}`)) {
          continue;
        }
        seen.add(`${className}:${message}`);
        const naming = this.knowledgeFile.chunks
          .filter(({ names }) => names.includes(className))
          .map((chunk) => chunk.address);
        const addresses = [...new Set([address, ...naming])];
        queries.push({ addresses, group: 'error', query: `${className}: ${message}` });
        queries.push({ addresses, group: 'message', query: message });
      }
    }

    return queries;
  }

  /**
   * Each group's score, and every query no address of which ranked in the top three.
   */
  score(queries: SearchEvalQuery[]): {
    groups: { [group in SearchEvalGroup]?: SearchEvalScore };
    misses: SearchEvalQuery[];
  } {
    const groups: { [group in SearchEvalGroup]?: SearchEvalScore } = {};
    const misses: SearchEvalQuery[] = [];
    for (const group of [...new Set(queries.map((query) => query.group))].sort()) {
      const ofGroup = queries.filter((query) => query.group === group);
      let reciprocalRank = 0;
      let top3 = 0;
      for (const query of ofGroup) {
        const rank = this.knowledge
          .search(query.query, SearchEval.LIMIT)
          .findIndex((hit) => query.addresses.includes(hit.address));
        reciprocalRank += rank === -1 ? 0 : 1 / (rank + 1);
        if (rank !== -1 && rank < 3) {
          top3++;
        } else {
          misses.push(query);
        }
      }
      groups[group] = {
        queries: ofGroup.length,
        reciprocalRank: Number((reciprocalRank / ofGroup.length).toFixed(3)),
        top3: Number((top3 / ofGroup.length).toFixed(3)),
      };
    }
    return { groups, misses };
  }

  /**
   * Every TypeScript source under `directory`, without specs.
   */
  private sourceFiles(directory: string): string[] {
    const absolute = join(this.rootDirectory, directory);
    return readdirSync(absolute, { recursive: true, withFileTypes: true })
      .filter(
        (entry) => entry.isFile() && entry.name.endsWith('.ts') && !/\.(spec|e2e-spec|ispec)\.ts$/.test(entry.name),
      )
      .map((entry) => join(entry.parentPath, entry.name));
  }
}
