/**
 * Writes the docs `@quadnix/octo-mcp` ships, `dist/docs/knowledge.json`: one chunk per page of the site, the
 * changelog included, and per declaration of the SDK reference the `/sdk` site renders from JSDoc, each in its
 * collection and division. Each chunk carries the docs-site address it lives at, so an agent and a user name the same
 * place. No chunk names a version of the package, so the build is the same before and after `nx release` versions it.
 * It refuses a page in no sidebar or without a description, a collection of no page, a declaration without a
 * `@group`, and two chunks at one address.
 *
 * It reads what the site's build loaded, `apps/octo-docs/build/mcp-source.json`: every page's address, title and
 * description, the sidebars, and the SDK reference's TypeDoc project with each declaration's address. The site is
 * built first (`README.md` E).
 *
 * Usage: node --loader ts-node/esm builder/write-mcp-docs.ts <octo-mcp directory>
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgeChunk, KnowledgeFile } from '../src/knowledge/knowledge-index/knowledge-index.type.js';
import { PageReaderUtility } from './mcp-docs/page-reader.utility.js';
import { SdkReaderUtility } from './mcp-docs/sdk-reader.utility.js';
import type { McpSourceFile } from './mcp-source.type.js';

const ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SITE_DIRECTORY = join(ROOT_DIRECTORY, 'apps', 'octo-docs');
const SOURCE_PATH = join(SITE_DIRECTORY, 'build', 'mcp-source.json');

const CHANGELOG_ID = 'reference/changelog';

/**
 * The site's docs folders a user reads, by the id of the docs plugin serving each, with the collection each is and
 * the pages left out of it: Guides leaves out the contributor pages and the changelog, which is a collection of its
 * own, one page, undivided.
 */
const FOLDERS: { collection: string; id: string; include: (id: string) => boolean; undivided?: boolean }[] = [
  {
    collection: 'Guides',
    id: 'default',
    include: (id: string) => !id.startsWith('contributions/') && id !== CHANGELOG_ID,
  },
  { collection: 'Architectures', id: 'architectures', include: () => true },
  { collection: 'Changelog', id: 'default', include: (id: string) => id === CHANGELOG_ID, undivided: true },
];

const packageDirectory = resolve(process.argv[2] ?? '.');
const outputDirectory = join(packageDirectory, 'dist', 'docs');
if (!existsSync(SOURCE_PATH)) {
  throw new Error(`${relative(ROOT_DIRECTORY, SOURCE_PATH)} is missing! Build the docs site first.`);
}
const source = JSON.parse(readFileSync(SOURCE_PATH, 'utf8')) as McpSourceFile;

// Read the pages of each folder.
const chunks: KnowledgeChunk[] = [];
const folderOf = (id: string): McpSourceFile['folders'][number] => {
  const folder = source.folders.find((candidate) => candidate.id === id);
  if (!folder) {
    throw new Error(`The site has no docs folder "${id}"!`);
  }
  return folder;
};
for (const { collection, id, include, undivided } of FOLDERS) {
  const pages = PageReaderUtility.read(SITE_DIRECTORY, folderOf(id), { collection, include, undivided });
  if (pages.length === 0) {
    throw new Error(`The collection "${collection}" holds no page!`);
  }
  chunks.push(...pages);
}

// Read the SDK reference.
chunks.push(...(await SdkReaderUtility.read(source.sdk)));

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
const file: KnowledgeFile = { chunks };
writeFileSync(join(outputDirectory, 'knowledge.json'), JSON.stringify(file));
console.log(`Wrote ${chunks.length} chunks to ${relative(ROOT_DIRECTORY, join(outputDirectory, 'knowledge.json'))}.`);
