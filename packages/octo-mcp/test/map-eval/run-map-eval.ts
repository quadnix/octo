/**
 * Scores the map octo-mcp ships: an agent picks what it would read for every need in `needs.json`, in our words
 * and reworded, and the picks are scored against `baseline.json`. The target is 95% met, 0.5 extra per need.
 *
 * Usage: pnpm run map-eval [--model claude-sonnet-5-5] [--baseline]. `--baseline` writes this score as the new
 * baseline.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { MapEval, type MapEvalNeed, type MapEvalScore } from './map-eval.js';

const EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = join(EVAL_DIRECTORY, 'baseline.json');
const KNOWLEDGE_PATH = join(EVAL_DIRECTORY, '..', '..', 'dist', 'docs', 'knowledge.json');

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    model: { default: 'claude-sonnet-5-5', type: 'string' },
  },
});
if (!existsSync(KNOWLEDGE_PATH)) {
  throw new Error('octo-mcp is not built! Run `pnpm run build` first.');
}

// Ask the agent for every need, in both wordings.
const needs = JSON.parse(readFileSync(join(EVAL_DIRECTORY, 'needs.json'), 'utf8')) as MapEvalNeed[];
const requests = Object.fromEntries(
  needs.flatMap((need) => [
    [need.id, need.request],
    ...(need.reworded ? [[`${need.id}~reworded`, need.reworded]] : []),
  ]),
);
const mapEval = new MapEval(KnowledgeIndexService.fromFile(KNOWLEDGE_PATH), { model: values.model });
const picks = await mapEval.pick(requests);
const score = mapEval.score(needs, picks);

// Keep the picks, and report against the baseline.
const resultsDirectory = join(EVAL_DIRECTORY, 'results');
mkdirSync(resultsDirectory, { recursive: true });
writeFileSync(
  join(resultsDirectory, `${Date.now()}.json`),
  JSON.stringify({ model: values.model, picks, score }, null, 2),
);
const baseline = existsSync(BASELINE_PATH)
  ? (JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as MapEvalScore & { model: string })
  : undefined;
if (values.baseline) {
  writeFileSync(
    BASELINE_PATH,
    JSON.stringify(
      { extraPerNeed: score.extraPerNeed, met: score.met, model: values.model, requests: score.requests },
      null,
      2,
    ) + '\n',
  );
}

const versus = (before?: number): string => (before === undefined ? '' : ` (baseline ${before})`);
console.log(`Met: ${(score.met * 100).toFixed(1)}% of ${score.requests}${versus(baseline?.met)}`);
console.log(`Extra per need: ${score.extraPerNeed}${versus(baseline?.extraPerNeed)}`);
console.log(`Missed: ${score.misses.join(' ') || 'none'}`);
