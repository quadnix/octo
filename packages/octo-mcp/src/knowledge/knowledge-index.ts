import { readFileSync } from 'node:fs';

/**
 * One whole thing octo documents, with the address it lives at and the collection it is listed in.
 */
export type KnowledgeChunk = {
  /**
   * Where the thing lives: a docs-site path such as `/docs/fundamentals/anchors` or
   * `/sdk/octo-aws-cdk/class/AwsS3StorageServiceModuleSchema`, or, of a project, `run:` or `graph:`.
   */
  address: string;
  /**
   * The collection listing it: a docs folder (`Guides`, `Architectures`), `Changelog`, the area of a declaration's
   * `@group` (`Modules`, `Errors`), or, of a project, `Runs` and `Graphs`.
   */
  collection: string;
  content: string;
  /**
   * Where in its collection it sits: a page's sidebar category, or the rest of a declaration's `@group` after the
   * area (`Service/AwsS3StorageService`). A page at the top of a sidebar has none.
   */
  division?: string;
  /**
   * The exact names it holds: a declaration's own name and its members' names.
   */
  names: string[];
  /**
   * The thing in one line, as its source authors it: a page's description, TypeDoc's summary of a declaration.
   */
  summary: string;
  title: string;
};

/**
 * A collection of the index, with its divisions in the order its entries list them, and how many entries each holds.
 */
export type KnowledgeCollection = { divisions: { entries: number; name: string }[]; entries: number; name: string };

/**
 * The file `@quadnix/octo-mcp` ships its docs in: every chunk, each collection in order.
 */
export type KnowledgeFile = { chunks: KnowledgeChunk[] };

/**
 * The docs `@quadnix/octo-mcp` ships, or a project's state, to list by collection, filter by exact words, and read by
 * address.
 */
export class KnowledgeIndex {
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
   */
  constructor(chunks: KnowledgeChunk[], map?: string) {
    // Index each chunk by address, by collection, and by the tokens a lookup matches.
    for (const chunk of chunks) {
      this.chunks.set(chunk.address, chunk);
      this.chunksByCollection.set(chunk.collection, [...(this.chunksByCollection.get(chunk.collection) ?? []), chunk]);
      const fields = [chunk.title, chunk.summary, chunk.division ?? '', ...chunk.names];
      this.tokensByAddress.set(chunk.address, new Set(fields.flatMap((field) => KnowledgeIndex.tokenize(field))));
    }

    // Count each collection's entries, by division.
    for (const [name, entries] of this.chunksByCollection) {
      const divisions = new Map<string, number>();
      for (const { division } of entries.filter(({ division }) => division)) {
        divisions.set(division!, (divisions.get(division!) ?? 0) + 1);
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
  static fromFile(path: string): KnowledgeIndex {
    const { chunks } = JSON.parse(readFileSync(path, 'utf8')) as KnowledgeFile;
    return new KnowledgeIndex(chunks);
  }

  /**
   * The whole tokens of `text`, in lower case: runs of letters and digits, kept whole across an inner `.`, `-` or
   * `_`, so `0.2.4`, `Zero-Cost` and `aws_s3_bucket` are one token each.
   */
  static tokenize(text: string): string[] {
    return text.toLowerCase().match(/[\p{L}\p{N}]+(?:[._-][\p{L}\p{N}]+)*/gu) ?? [];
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

    const wanted = KnowledgeIndex.tokenize(words);
    return entries.filter(({ address }) => wanted.every((word) => this.tokensByAddress.get(address)!.has(word)));
  }

  /**
   * The chunk at `address`, and the chunks under it at `address#…`: a page's changelog entries, a command's output.
   */
  read(address: string): { children: KnowledgeChunk[]; chunk?: KnowledgeChunk } {
    const prefix = address.includes('#') ? undefined : `${address}#`;
    const children = prefix ? [...this.chunks.values()].filter((chunk) => chunk.address.startsWith(prefix)) : [];
    return { children, chunk: this.chunks.get(address) };
  }

  /**
   * The map: one line per collection, with its entry count and its divisions.
   */
  private writeMap(): string {
    const lines = this.collections.map(({ divisions, entries, name }) => {
      const divided = divisions.map((division) => `${division.name} ${division.entries}`).join(', ');
      return `- ${name}, ${entries} ${entries === 1 ? 'entry' : 'entries'}${divided ? `: ${divided}` : ''}`;
    });
    return [
      "# Octo's knowledge",
      '`search` a collection to list its entries, or filter it by exact words; `read` an address it lists.',
      '',
      ...lines,
    ].join('\n');
  }
}
