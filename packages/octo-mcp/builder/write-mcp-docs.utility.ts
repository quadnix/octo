/**
 * Writes the docs `@quadnix/octo-mcp` ships, `dist/docs/knowledge.json`: the site's pages cut into their
 * sections, the SDK reference the `/sdk` site renders from JSDoc cut into its declarations and members, each
 * error class with the kinds of failure it is thrown for, and the map an agent reads first, each category, page and module
 * with its description. Each chunk carries the docs-site address it lives at, so an agent and a user name the
 * same place. No chunk names a version, so the build is the same before and after `nx release` versions the
 * package. It refuses a page, category or module the map has no description for.
 *
 * It reads what the site's build loaded, `apps/octo-docs/build/mcp-source.json`: every page's address, title and
 * description, the sidebars, and the SDK reference's TypeDoc project with each declaration's address. The site is
 * built first (`README.md` E).
 *
 * Usage: node --loader ts-node/esm builder/write-mcp-docs.utility.ts <octo-mcp directory>
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgeChunk, KnowledgeFile } from '../src/knowledge/knowledge-index.js';
import { MapWriterUtility, type SidebarItem } from './mcp-docs/map-writer.utility.js';
import { type MapPage, PageReaderUtility } from './mcp-docs/page-reader.utility.js';
import { SdkReaderUtility } from './mcp-docs/sdk-reader.utility.js';
import type { McpSourceFile } from './mcp-source.type.js';

const ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SITE_DIRECTORY = join(ROOT_DIRECTORY, 'apps', 'octo-docs');
const SOURCE_PATH = join(SITE_DIRECTORY, 'build', 'mcp-source.json');

/**
 * The site's docs folders a user reads, by the id of the docs plugin serving each, with the pages left out of each:
 * the contributor pages.
 */
const FOLDERS = [
  { exclude: /^contributions\//, id: 'default' },
  { exclude: /^$/, id: 'architectures' },
];

const packageDirectory = resolve(process.argv[2] ?? '.');
const outputDirectory = join(packageDirectory, 'dist', 'docs');
if (!existsSync(SOURCE_PATH)) {
  throw new Error(`${relative(ROOT_DIRECTORY, SOURCE_PATH)} is missing! Build the docs site first.`);
}
const source = JSON.parse(readFileSync(SOURCE_PATH, 'utf8')) as McpSourceFile;

// Read the pages, keeping each one the map lists by its folder and id.
const chunks: KnowledgeChunk[] = [];
const pages = new Map<string, MapPage>();
const folders = FOLDERS.map(({ exclude, id }) => {
  const folder = source.folders.find((candidate) => candidate.id === id);
  if (!folder) {
    throw new Error(`The site has no docs folder "${id}"!`);
  }
  const read = PageReaderUtility.read(SITE_DIRECTORY, folder, exclude);
  chunks.push(...read.chunks);
  for (const [pageId, page] of read.pages) {
    pages.set(`${id}/${pageId}`, page);
  }
  return { folder: id, items: Object.values(folder.sidebars).flat() as SidebarItem[] };
});

// Read the SDK reference.
chunks.push(...(await SdkReaderUtility.read(source.sdk)));

// Map them.
const map = MapWriterUtility.write(folders, pages, chunks);

// Refuse two chunks at one address, and write the file.
const addresses = new Set<string>();
for (const { address } of chunks) {
  if (addresses.has(address)) {
    throw new Error(`Two chunks share the address "${address}"!`);
  }
  addresses.add(address);
}
rmSync(outputDirectory, { force: true, recursive: true });
mkdirSync(outputDirectory, { recursive: true });
const file: KnowledgeFile = { chunks, map };
writeFileSync(join(outputDirectory, 'knowledge.json'), JSON.stringify(file));
console.log(`Wrote ${chunks.length} chunks to ${relative(ROOT_DIRECTORY, join(outputDirectory, 'knowledge.json'))}.`);
