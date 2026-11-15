/**
 * Scores `search` over the docs octo-mcp ships, offline and with no model: each query is an exact name or message
 * an agent sends, answered by one address. Prints each group against `baseline.json`.
 *
 * Usage: pnpm run search-eval [--baseline] [--misses]. `--baseline` writes this score as the new baseline;
 * `--misses` lists every query answered outside the top three.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { type KnowledgeFile, KnowledgeIndex } from '../../src/knowledge/knowledge-index.js';
import { SearchEval, type SearchEvalScore } from './search-eval.js';

const EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = join(EVAL_DIRECTORY, 'baseline.json');
const KNOWLEDGE_PATH = join(EVAL_DIRECTORY, '..', '..', 'dist', 'docs', 'knowledge.json');
const ROOT_DIRECTORY = join(EVAL_DIRECTORY, '..', '..', '..', '..');

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    misses: { default: false, type: 'boolean' },
  },
});
if (!existsSync(KNOWLEDGE_PATH)) {
  throw new Error('octo-mcp is not built! Run `pnpm run build` first.');
}

// Score every query.
const knowledgeFile = JSON.parse(readFileSync(KNOWLEDGE_PATH, 'utf8')) as KnowledgeFile;
const searchEval = new SearchEval(
  new KnowledgeIndex(knowledgeFile.chunks, knowledgeFile.map),
  knowledgeFile,
  ROOT_DIRECTORY,
);
const { groups, misses } = searchEval.score(searchEval.queries());

// Report against the baseline.
const baseline = existsSync(BASELINE_PATH)
  ? (JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as { [group: string]: SearchEvalScore })
  : undefined;
if (values.baseline) {
  writeFileSync(BASELINE_PATH, JSON.stringify(groups, null, 2) + '\n');
}
for (const [group, score] of Object.entries(groups)) {
  const before = baseline?.[group];
  console.log(
    `${group.padEnd(8)} top 3 ${(score.top3 * 100).toFixed(1)}%` +
      (before ? ` (baseline ${(before.top3 * 100).toFixed(1)}%)` : '') +
      `, reciprocal rank ${score.reciprocalRank}` +
      (before ? ` (baseline ${before.reciprocalRank})` : '') +
      `, of ${score.queries}`,
  );
}
if (values.misses) {
  console.log('', ...misses.map(({ addresses, group, query }) => `\n${group}: "${query}" → ${addresses[0]}`));
}
