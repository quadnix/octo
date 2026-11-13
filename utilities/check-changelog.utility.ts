/**
 * Fails when the changelog page has no entry for the version `nx release` would publish next. Passes
 * when nothing would be released.
 *
 * Usage: node --loader ts-node/esm utilities/check-changelog.utility.ts
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseVersion } from 'nx/release/index.js';

const ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHANGELOG_PATH = join(ROOT_DIRECTORY, 'apps', 'octo-docs', 'docs', 'reference', 'changelog.mdx');

const { workspaceVersion } = await releaseVersion({
  dryRun: true,
  gitCommit: false,
  gitTag: false,
  stageChanges: false,
  verbose: false,
});
const entries = [...readFileSync(CHANGELOG_PATH, 'utf8').matchAll(/^## (\d+\.\d+\.\d+)$/gm)].map(([, entry]) => entry);

// Answer, and exit, since nx leaves handles open.
if (workspaceVersion && !entries.includes(workspaceVersion)) {
  console.error(
    `The changelog has no entry for ${workspaceVersion}! Write "## ${workspaceVersion}" in ${CHANGELOG_PATH}.`,
  );
  process.exit(1);
}
console.log(workspaceVersion ? `The changelog has an entry for ${workspaceVersion}.` : 'Nothing would be released.');
process.exit(0);
