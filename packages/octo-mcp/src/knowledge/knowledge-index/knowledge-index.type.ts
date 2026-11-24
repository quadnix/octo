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
   * Whether reading the entry it sits under shows it whole, rather than listing it.
   */
  inFull?: true;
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
