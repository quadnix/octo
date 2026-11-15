/**
 * Writes the docs `@quadnix/octo-mcp` ships, `dist/docs/knowledge.json`: the site's pages cut into their
 * sections, the SDK reference the `/sdk` site renders from JSDoc cut into its declarations and members, every
 * error message the published packages throw, and the map an agent reads first, each category, page and module
 * with its description. Each chunk carries the docs-site address it lives at, so an agent and a user name the
 * same place. No chunk names a version, so the build is the same before and after `nx release` versions the
 * package. It refuses a page, category or module the map has no description for.
 *
 * Usage: node --loader ts-node/esm ../../utilities/write-mcp-docs.utility.ts <octo-mcp directory>
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgeChunk, KnowledgeFile } from '../packages/octo-mcp/src/knowledge/knowledge-index.js';
import { ErrorReaderUtility } from './mcp-docs/error-reader.utility.js';
import { MapWriterUtility } from './mcp-docs/map-writer.utility.js';
import { type MapPage, PageReaderUtility } from './mcp-docs/page-reader.utility.js';
import { SdkReaderUtility } from './mcp-docs/sdk-reader.utility.js';
import { SidebarReaderUtility } from './mcp-docs/sidebar-reader.utility.js';

const ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIRECTORY = join(ROOT_DIRECTORY, 'apps', 'octo-docs');

/**
 * The site's page folders a user reads, with the route each is served under. The contributor pages are left out.
 */
const PAGE_FOLDERS = [
  { exclude: /^contributions\//, folder: 'docs', route: '/docs', sidebar: 'sidebars.ts' },
  { exclude: /^$/, folder: 'architectures', route: '/architectures', sidebar: 'sidebars-architectures.ts' },
];

const packageDirectory = resolve(process.argv[2] ?? '.');
const outputDirectory = join(packageDirectory, 'dist', 'docs');

// Read the pages, keeping each one's title and description by its sidebar id.
const chunks: KnowledgeChunk[] = [];
const pages = new Map<string, MapPage>();
for (const { exclude, folder, route } of PAGE_FOLDERS) {
  const read = PageReaderUtility.read(join(SITE_DIRECTORY, folder), folder, route, exclude);
  chunks.push(...read.chunks);
  for (const [id, page] of read.pages) {
    pages.set(id, page);
  }
}

// Read the SDK reference, with the index `octo-aws-cdk` is documented through, as the site's build does.
const awsCdkDirectory = join(ROOT_DIRECTORY, 'packages', 'octo-aws-cdk');
execFileSync('pnpm', ['run', '--silent', 'generate-index'], { cwd: awsCdkDirectory, stdio: 'ignore' });
try {
  chunks.push(...(await SdkReaderUtility.read(ROOT_DIRECTORY)));
} finally {
  execFileSync('pnpm', ['run', '--silent', 'generate-index', '--rm'], { cwd: awsCdkDirectory, stdio: 'ignore' });
}

// Read the errors.
chunks.push(...ErrorReaderUtility.read(ROOT_DIRECTORY));

// Map them.
const folders = PAGE_FOLDERS.map(({ folder, sidebar }) => ({
  folder,
  items: Object.values(SidebarReaderUtility.read(join(SITE_DIRECTORY, sidebar))).flat(),
}));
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
