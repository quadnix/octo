/**
 * Writes the docs `@quadnix/octo-mcp` ships, `dist/docs/knowledge.json`: one chunk per page of the site, per version
 * of the changelog, and per declaration of the SDK reference the `/sdk` site renders from JSDoc, each in its
 * collection and division. Each chunk carries the docs-site address it lives at, so an agent and a user name the same
 * place. No chunk names a version of the package, so the build is the same before and after `nx release` versions it.
 * It refuses a page in no sidebar or without a description, a declaration without a `@group`, and two chunks at one
 * address.
 *
 * It reads what the site's build loaded, `apps/octo-docs/build/mcp-source.json`: every page's address, title and
 * description, the sidebars, and the SDK reference's TypeDoc project with each declaration's address; and the
 * changelog page as the site built it, for each version's anchor. The site is built first (`README.md` E).
 *
 * Usage: node --loader ts-node/esm builder/write-mcp-docs.utility.ts <octo-mcp directory>
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgeChunk, KnowledgeFile } from '../src/knowledge/knowledge-index/knowledge-index.type.js';
import { ChangelogReaderUtility } from './mcp-docs/changelog-reader.utility.js';
import { PageReaderUtility } from './mcp-docs/page-reader.utility.js';
import { SdkReaderUtility } from './mcp-docs/sdk-reader.utility.js';
import type { McpSourceFile } from './mcp-source.type.js';

const ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SITE_DIRECTORY = join(ROOT_DIRECTORY, 'apps', 'octo-docs');
const BUILD_DIRECTORY = join(SITE_DIRECTORY, 'build');
const SOURCE_PATH = join(BUILD_DIRECTORY, 'mcp-source.json');

/**
 * The changelog page: the docs folder and id it has, and the collection it is.
 */
const CHANGELOG = { collection: 'Changelog', folder: 'default', id: 'reference/changelog' };

/**
 * The site's docs folders a user reads, by the id of the docs plugin serving each, with the collection each is and
 * the pages left out of it: the contributor pages, and the changelog, a collection of its own.
 */
const FOLDERS = [
  { collection: 'Guides', exclude: /^(contributions\/|reference\/changelog$)/, id: 'default' },
  { collection: 'Architectures', exclude: /^$/, id: 'architectures' },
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
for (const { collection, exclude, id } of FOLDERS) {
  chunks.push(...PageReaderUtility.read(SITE_DIRECTORY, folderOf(id), { collection, exclude }));
}

// Read the changelog by version, at the anchors the site built.
const changelog = folderOf(CHANGELOG.folder).pages.find(({ id }) => id === CHANGELOG.id);
if (!changelog) {
  throw new Error(`The site has no page "${CHANGELOG.id}"!`);
}
const changelogHtml = readFileSync(join(BUILD_DIRECTORY, changelog.permalink, 'index.html'), 'utf8');
chunks.push(...ChangelogReaderUtility.read(SITE_DIRECTORY, changelog, changelogHtml, CHANGELOG.collection));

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
