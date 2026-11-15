/**
 * A page of the site as Docusaurus loaded it.
 */
type McpSourcePage = {
  description: string;
  /**
   * Its id in the sidebars, its path under the folder without an extension.
   */
  id: string;
  permalink: string;
  /**
   * Its file, relative to the site.
   */
  source: string;
  title: string;
};

/**
 * What the site hands `@quadnix/octo-mcp`'s builder, written to `build/mcp-source.json`: each docs folder's pages and
 * sidebars, and the SDK reference's TypeDoc project with the permalink of each declaration it serves a page or a
 * fragment for.
 */
export type McpSourceFile = {
  folders: { id: string; pages: McpSourcePage[]; sidebars: { [sidebarId: string]: unknown[] } }[];
  sdk: { permalinks: { [reflectionId: string]: string }; project: unknown };
};
