import { readFileSync } from 'node:fs';
import type * as Sqlite from 'node:sqlite';

// Loaded as a built-in, a name Jest's resolver does not know for `node:sqlite`.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof Sqlite;

/**
 * One piece of what octo documents, with the address it lives at.
 */
export type KnowledgeChunk = {
  /**
   * Where the piece lives: a docs-site path such as `/docs/fundamentals/anchors#matching-anchors` or
   * `/sdk/octo-aws-cdk/class/AwsS3StorageServiceModuleSchema#bucketName`.
   */
  address: string;
  content: string;
  /**
   * The exact names the piece is found by before any other: a declaration's or member's own name, a command and
   * its outcome. A query naming one exactly ranks the piece first.
   */
  keywords: string[];
  /**
   * Every exact name the piece holds: classes, inputs, Terraform types, flags.
   */
  names: string[];
  /**
   * Where the piece comes from: a docs page or the SDK reference; or, of a project, a command
   * it ran or the model graph of a commit. A `module` chunk is the SDK reference of a module's own classes, its
   * declaration and its inputs.
   */
  source: 'graph' | 'module' | 'page' | 'run' | 'sdk';
  /**
   * The piece in one line: a page's description, a declaration's summary, or what a command or commit came to.
   */
  summary: string;
  /**
   * The piece's headings, outermost first, joined by ` › `.
   */
  title: string;
};

/**
 * The file `@quadnix/octo-mcp` ships its docs in: the chunks, and the map an agent reads first, every page and
 * module with what it covers.
 */
export type KnowledgeFile = { chunks: KnowledgeChunk[]; map: string };

/**
 * One chunk a search found, best first.
 */
export type KnowledgeHit = Pick<KnowledgeChunk, 'address' | 'source' | 'summary' | 'title'>;

/**
 * The docs `@quadnix/octo-mcp` ships, to search by relevance and read by address.
 */
export class KnowledgeIndex {
  /**
   * How much a term found in each column counts, in the order the table declares them.
   */
  static readonly COLUMN_WEIGHTS = { content: 2, keywords: 10, names: 5, title: 10 };

  /**
   * How much a chunk from each source counts against the others: a page explains and a module is what a
   * definition file uses, so both win a tie with the rest of the SDK reference.
   */
  static readonly SOURCE_PRIORS: { [source in KnowledgeChunk['source']]: number } = {
    graph: 1,
    module: 1.5,
    page: 1.5,
    run: 1,
    sdk: 1,
  };

  /**
   * Words a query is not searched for, since nearly every chunk holds them.
   */
  static readonly STOP_WORDS = new Set(
    (
      'a an and are as at be but by can do does for from has have how i if in into is it its me my of on or ' +
      'our should so that the their them then there these this to was we what when where which who why will ' +
      'with you your'
    ).split(' '),
  );

  private readonly chunks = new Map<string, KnowledgeChunk>();

  private readonly chunksByKeyword = new Map<string, KnowledgeChunk[]>();

  private readonly database = new DatabaseSync(':memory:');

  /**
   * @param chunks
   * @param map Every page and module of the docs with what it covers; empty for a project's index.
   */
  constructor(
    chunks: KnowledgeChunk[],
    readonly map = '',
  ) {
    this.database.exec(
      'CREATE VIRTUAL TABLE chunks USING fts5(' +
        'address UNINDEXED, prior UNINDEXED, title, keywords, names, content, tokenize = "porter unicode61")',
    );
    const insert = this.database.prepare(
      'INSERT INTO chunks (address, prior, title, keywords, names, content) VALUES (?, ?, ?, ?, ?, ?)',
    );
    this.database.exec('BEGIN');
    for (const chunk of chunks) {
      this.chunks.set(chunk.address, chunk);
      for (const keyword of chunk.keywords) {
        this.chunksByKeyword.set(keyword, [...(this.chunksByKeyword.get(keyword) ?? []), chunk]);
      }
      const names = chunk.names.flatMap((name) => [name, KnowledgeIndex.splitName(name)]);
      const prior = KnowledgeIndex.SOURCE_PRIORS[chunk.source];
      insert.run(chunk.address, prior, chunk.title, chunk.keywords.join(' '), names.join(' '), chunk.content);
    }
    this.database.exec('COMMIT');
  }

  /**
   * The index of a file `write-mcp-docs` wrote.
   */
  static fromFile(path: string): KnowledgeIndex {
    const { chunks, map } = JSON.parse(readFileSync(path, 'utf8')) as KnowledgeFile;
    return new KnowledgeIndex(chunks, map);
  }

  /**
   * A name split into its words: `AwsS3StorageServiceModule` to `Aws S3 Storage Service Module`.
   */
  static splitName(name: string): string {
    return name
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/[^A-Za-z0-9]+/g, ' ')
      .trim();
  }

  /**
   * The chunk at `address`, and the chunks under it: a page's sections, a declaration's members.
   */
  read(address: string): { children: KnowledgeChunk[]; chunk?: KnowledgeChunk } {
    const prefix = address.includes('#') ? undefined : `${address}#`;
    const children = prefix ? [...this.chunks.values()].filter((chunk) => chunk.address.startsWith(prefix)) : [];
    return { children, chunk: this.chunks.get(address) };
  }

  /**
   * The chunks matching any word of `query`, ranked by BM25 over title, keywords, names and content. A chunk the
   * query names exactly comes first: one whose keyword is an identifier in the query (`AppLockError`, `bucketName`)
   * or the whole query, or is a word of the query and whose names hold such an identifier (`bucketName` of a
   * `…Schema` the query names). A word after `-` is a flag, never an identifier. Of two that score alike, the later
   * address comes first, which for a project's runs and commits is the newer.
   */
  search(query: string, limit: number): KnowledgeHit[] {
    const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].filter(
      (term) => term.length > 1 && !KnowledgeIndex.STOP_WORDS.has(term),
    );
    if (terms.length === 0) {
      return [];
    }

    // Rank every match by BM25.
    const { content, keywords, names, title } = KnowledgeIndex.COLUMN_WEIGHTS;
    const rows = this.database
      .prepare(
        'SELECT address FROM chunks WHERE chunks MATCH ? ' +
          `ORDER BY prior * bm25(chunks, 0, 0, ${title}, ${keywords}, ${names}, ${content}), address DESC`,
      )
      .all(terms.map((term) => `"${term}"`).join(' OR ')) as { address: string }[];

    // Put the chunks the query names exactly first.
    const words = [...query.matchAll(/(?<!-)\b[\p{L}\p{N}_]+/gu)].map(([word]) => word);
    const identifiers = new Set(words.filter((word) => word === query.trim() || /\p{Ll}\p{Lu}|_/u.test(word)));
    const exact = new Set(
      words.flatMap((word) =>
        (this.chunksByKeyword.get(word) ?? [])
          .filter((chunk) => identifiers.has(word) || chunk.names.some((name) => identifiers.has(name)))
          .map((chunk) => chunk.address),
      ),
    );
    const ranked = [
      ...rows.filter(({ address }) => exact.has(address)),
      ...rows.filter(({ address }) => !exact.has(address)),
    ];

    return ranked.slice(0, limit).map(({ address }) => {
      const { source, summary, title: chunkTitle } = this.chunks.get(address)!;
      return { address, source, summary, title: chunkTitle };
    });
  }
}
