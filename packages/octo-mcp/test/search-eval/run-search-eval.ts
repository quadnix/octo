/**
 * Checks `search` over the docs octo-mcp ships, offline and with no model: every entry must come back when its
 * collection is looked up by its own name. Prints each group against `baseline.json`, lists every miss, and fails
 * on one.
 *
 * Usage: pnpm run search-eval [--baseline]. `--baseline` writes this score as the new baseline.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import type { KnowledgeFile } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';
import { SearchEval, type SearchEvalScore } from './search-eval.js';

const EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = join(EVAL_DIRECTORY, 'baseline.json');
const KNOWLEDGE_PATH = join(EVAL_DIRECTORY, '..', '..', 'dist', 'docs', 'knowledge.json');

const { values } = parseArgs({ options: { baseline: { default: false, type: 'boolean' } } });
if (!existsSync(KNOWLEDGE_PATH)) {
  throw new Error('octo-mcp is not built! Run `pnpm run build` first.');
}

// Look every entry up by its own name.
const knowledgeFile = JSON.parse(readFileSync(KNOWLEDGE_PATH, 'utf8')) as KnowledgeFile;
const searchEval = new SearchEval(new KnowledgeIndexService(knowledgeFile.chunks), knowledgeFile);
const { groups, misses } = searchEval.score(searchEval.queries());

// Report against the baseline, then every miss.
const baseline = existsSync(BASELINE_PATH)
  ? (JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as { [group: string]: SearchEvalScore })
  : undefined;
if (values.baseline) {
  writeFileSync(BASELINE_PATH, JSON.stringify(groups, null, 2) + '\n');
}
for (const [group, score] of Object.entries(groups)) {
  const before = baseline?.[group];
  console.log(
    `${group.padEnd(12)} found ${(score.found * 100).toFixed(1)}%` +
      (before ? ` (baseline ${(before.found * 100).toFixed(1)}%)` : '') +
      ` of ${score.entries}`,
  );
}
for (const { address, collection, words } of misses) {
  console.log(`missed: ${collection} "${words}" → ${address}`);
}
if (misses.length > 0) {
  process.exitCode = 1;
}
