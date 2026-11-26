import { readFileSync } from 'node:fs';
import { AddressUtility } from '../../utilities/address/address.utility.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import type { KnowledgeChunk, KnowledgeCollection, KnowledgeFile } from './knowledge-index.type.js';

/**
 * A token: letters and digits, with an inner `.`, `-` or `_` kept inside it, so `0.2.4` and `aws_s3_bucket` are one
 * token each.
 */
const TOKEN_PATTERN = /[\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*/gu;

/**
 * The docs `@quadnix/octo-mcp` ships, or a project's state, to list by collection, filter by exact words, and read by
 * address.
 */
export class KnowledgeIndexService {
  /**
   * Each collection, in the order its first chunk was given.
   */
  readonly collections: KnowledgeCollection[] = [];

  /**
   * Every collection with its divisions and entry counts, and how to look them up: what `read` `map` answers.
   */
  readonly map: string;

  private readonly chunks = new Map<string, KnowledgeChunk>();

  private readonly chunksByCollection = new Map<string, KnowledgeChunk[]>();

  private readonly tokensByAddress = new Map<string, Set<string>>();

  /**
   * @param chunks Every chunk, each collection's in the order it lists them.
   * @param map The map to answer instead of the one derived from the collections, such as a project's.
   * @param notes A line to say after the listing of a collection, by collection name.
   */
  constructor(
    chunks: KnowledgeChunk[],
    map?: string,
    private readonly notes: Record<string, string> = {},
  ) {
    // Index each chunk by address, by collection, and by the tokens a lookup matches.
    for (const chunk of chunks) {
      this.chunks.set(chunk.address, chunk);
      const entries = this.chunksByCollection.get(chunk.collection) ?? [];
      this.chunksByCollection.set(chunk.collection, entries);
      entries.push(chunk);
      const fields = [chunk.title, chunk.summary, chunk.division ?? '', ...chunk.names];
      this.tokensByAddress.set(
        chunk.address,
        new Set(fields.flatMap((field) => KnowledgeIndexService.tokenize(field))),
      );
    }

    // Count each collection's entries, by division.
    for (const [name, entries] of this.chunksByCollection) {
      const divisions = new Map<string, number>();
      for (const { division } of entries) {
        if (division) {
          divisions.set(division, (divisions.get(division) ?? 0) + 1);
        }
      }
      this.collections.push({
        divisions: [...divisions].map(([division, count]) => ({ entries: count, name: division })),
        entries: entries.length,
        name,
      });
    }

    this.map = map ?? this.writeMap();
  }

  /**
   * The index of a file `write-mcp-docs` wrote.
   */
  static fromFile(path: string): KnowledgeIndexService {
    const { chunks } = JSON.parse(readFileSync(path, 'utf8')) as KnowledgeFile;
    return new KnowledgeIndexService(chunks);
  }

  /**
   * The whole tokens of `text`, in lower case: runs of letters and digits, kept whole across an inner `.`, `-` or
   * `_`, so `0.2.4`, `Zero-Cost` and `aws_s3_bucket` are one token each.
   */
  static tokenize(text: string): string[] {
    return text.toLowerCase().match(TOKEN_PATTERN) ?? [];
  }

  /**
   * The entries of `collection` in its order, or with `words` only those holding every word as a whole token, in
   * any case, in their title, summary, division or names. `undefined` when the index has no such collection.
   */
  lookup(collection: string, words = ''): KnowledgeChunk[] | undefined {
    const entries = this.chunksByCollection.get(collection);
    if (!entries) {
      return undefined;
    }

    const wanted = KnowledgeIndexService.tokenize(words);
    return entries.filter(({ address }) => wanted.every((word) => this.tokensByAddress.get(address)!.has(word)));
  }

  /**
   * The line to say after the listing of `collection`, when it has one.
   */
  note(collection: string): string | undefined {
    return this.notes[collection];
  }

  /**
   * The chunk at `address`, and the chunks under it at `address#…`, such as a command's output.
   */
  read(address: string): { children: KnowledgeChunk[]; chunk?: KnowledgeChunk } {
    const prefix = `${address}#`;
    const children =
      AddressUtility.parse(address).fragment === undefined
        ? [...this.chunks.values()].filter((chunk) => chunk.address.startsWith(prefix))
        : [];
    return { children, chunk: this.chunks.get(address) };
  }

  /**
   * The other entries a declaration's author filed under its `@group` division, in the collection's order: one
   * subject, such as a module and its schema. None for a docs page, whose division is a sidebar category.
   */
  sameDivision(address: string): KnowledgeChunk[] {
    const chunk = this.chunks.get(address);
    const { kind } = AddressUtility.parse(address);
    const isDeclaration = address.startsWith('/sdk/') || kind === 'project' || kind === 'package';
    if (!isDeclaration || !chunk?.division) {
      return [];
    }
    return (this.chunksByCollection.get(chunk.collection) ?? []).filter(
      (other) => other.division === chunk.division && other.address !== address,
    );
  }

  /**
   * The map: one line per collection, with its entry count and its divisions.
   */
  private writeMap(): string {
    const lines = this.collections.map(({ divisions, entries, name }) => {
      const divided = divisions.map((division) => `${division.name} ${division.entries}`).join(', ');
      return `- ${name}, ${AnswerUtility.count(entries, 'entry', 'entries')}${divided ? `: ${divided}` : ''}`;
    });
    return [
      "# Octo's knowledge",
      '`search` a collection to list its entries, or filter it by exact words; `read` an address it lists.',
      '',
      ...lines,
    ].join('\n');
  }
}
