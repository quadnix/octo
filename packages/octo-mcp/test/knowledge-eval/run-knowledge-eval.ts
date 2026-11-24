/**
 * Measures target 2: for every request in `requests.json`, in our words, an agent looks up and reads octo's docs and
 * the recorded project, and is scored on reading an entry of every answer group; `--reworded` asks each rewording too.
 * Checks the request set first, and asks no model when it is unfit. Each run's transcripts land in
 * `results/<time>.json`; `--transcripts` scores such a file again, against the request set as it is now, with no model,
 * and `--replay` does so after looking each recorded search up again in the docs as they are now. Prints the share met
 * against `baseline.json`, then per collection, then every miss with its searches and reads.
 *
 * Usage: pnpm run knowledge-eval [--model claude-haiku-5-5] [--concurrency 4] [--maxBudgetDollars 0.5]
 * [--only id,id] [--reworded] [--transcripts <file>] [--replay <file>] [--baseline]. `--only` asks and scores only the
 * requests at those ids; `--baseline` writes this score as the last measured, and is refused with `--only` and
 * `--replay`. Every run without `--transcripts` or `--replay` costs usage.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../src/knowledge/module-knowledge/module-knowledge.service.js';
import { ProjectKnowledgeUtility } from '../../src/knowledge/project-knowledge/project-knowledge.utility.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { KnowledgeEvalAgentHelper } from './knowledge-eval-agent.helper.js';
import {
  KnowledgeEvalHelper,
  type KnowledgeEvalRequestSet,
  type KnowledgeEvalScore,
  type KnowledgeEvalTranscript,
} from './knowledge-eval.helper.js';

const BASELINE_PATH = join(KnowledgeEvalHelper.EVAL_DIRECTORY, 'baseline.json');

/**
 * `baseline.json`: the target, and the last measured score, `null` until one is measured: the shares met, the reads
 * answering nothing (in all, and the wordings making any), the model, when the run asked it in Unix milliseconds,
 * and what it cost.
 */
type Baseline = {
  measured:
    | (Pick<KnowledgeEvalScore, 'collections' | 'met' | 'requests'> & {
        askedAt: number;
        costDollars: number;
        extraReads: { reads: number; requests: number };
        model: string;
      })
    | null;
  target: { met: number };
};

/**
 * One run's `results/<time>.json`: the model asked, when, in Unix milliseconds, and every transcript.
 */
type Results = { askedAt: number; model: string; transcripts: KnowledgeEvalTranscript[] };

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    concurrency: { default: '4', type: 'string' },
    maxBudgetDollars: { default: '0.5', type: 'string' },
    model: { default: 'claude-haiku-5-5', type: 'string' },
    only: { type: 'string' },
    replay: { type: 'string' },
    reworded: { default: false, type: 'boolean' },
    transcripts: { type: 'string' },
  },
});

// Refuse a request set unfit to measure with.
const docs = new KnowledgeIndexService(ShippedKnowledgeUtility.read().chunks);
const knowledgeEval = new KnowledgeEvalHelper(docs);
const requestSet = KnowledgeEvalHelper.readRequests();
const problems = await knowledgeEval.check(requestSet);
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}

// Keep only the requests `--only` names, refusing an id the set does not hold and a baseline of part of the set.
const only = values.only?.split(',');
const ids = Object.values(requestSet)
  .flat()
  .map(({ id }) => id);
const unknown = only?.filter((id) => !ids.includes(id)) ?? [];
if (unknown.length > 0) {
  throw new Error(`No request is at "${unknown.join(',')}"!`);
}
if (values.replay && values.baseline) {
  throw new Error('A baseline is measured by asking, not by --replay!');
}
if (only && values.baseline) {
  throw new Error('A baseline is measured on every request, not with --only!');
}
const chosen: KnowledgeEvalRequestSet = only
  ? {
      collections: requestSet.collections.filter(({ id }) => only.includes(id)),
      guides: requestSet.guides.filter(({ id }) => only.includes(id)),
      users: requestSet.users.filter(({ id }) => only.includes(id)),
    }
  : requestSet;

// Ask each request in our words only, unless `--reworded` asks the rewording too.
const asked: KnowledgeEvalRequestSet = Object.fromEntries(
  Object.entries(chosen).map(([list, requests]) => [
    list,
    requests.map(({ reworded, ...request }) => (values.reworded ? { ...request, reworded } : request)),
  ]),
) as KnowledgeEvalRequestSet;

// Read the transcripts given, or ask the agent every wording and keep what it did.
let results: Results;
if (values.replay) {
  results = JSON.parse(readFileSync(resolve(values.replay), 'utf8')) as Results;
  results.transcripts = await knowledgeEval.replay(results.transcripts);
} else if (values.transcripts) {
  results = JSON.parse(readFileSync(resolve(values.transcripts), 'utf8')) as Results;
} else {
  const { map: projectMap } = (await ProjectKnowledgeUtility.readIndex(
    KnowledgeEvalHelper.PROJECT_DIRECTORY,
    new ModuleKnowledgeService(),
  ))!;
  const version = (
    JSON.parse(readFileSync(join(KnowledgeEvalHelper.EVAL_DIRECTORY, '..', '..', 'package.json'), 'utf8')) as {
      version: string;
    }
  ).version;
  const agent = new KnowledgeEvalAgentHelper(docs, {
    maxBudgetDollars: Number(values.maxBudgetDollars),
    model: values.model,
    projectMap,
    version,
  });

  // Work through the wordings a few sessions at a time, stopping at the first session the API refuses.
  const queue = [...KnowledgeEvalHelper.wordings(asked)];
  const transcripts: KnowledgeEvalTranscript[] = [];
  await Promise.all(
    Array.from({ length: Number(values.concurrency) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const [id, { request }] = next;
        try {
          transcripts.push(await agent.ask(id, request));
          console.error(`${transcripts.length} asked: ${id}`);
        } catch (error) {
          console.error((error as Error).message);
          queue.length = 0;
          process.exitCode = 1;
        }
      }
    }),
  );

  const resultsDirectory = join(KnowledgeEvalHelper.EVAL_DIRECTORY, 'results');
  mkdirSync(resultsDirectory, { recursive: true });
  results = { askedAt: Date.now(), model: values.model, transcripts };
  const resultsPath = join(resultsDirectory, `${results.askedAt}.json`);
  writeFileSync(resultsPath, JSON.stringify(results, null, 2) + '\n');
  console.log(`Transcripts: ${resultsPath}`);
}

// Score, and keep it as the last measured when asked.
const score = await knowledgeEval.score(asked, results.transcripts);
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Baseline;
if (values.baseline && score.notAsked.length > 0) {
  throw new Error('A baseline is measured on every request, and some were not asked!');
}
if (values.baseline) {
  const measured = {
    askedAt: results.askedAt,
    collections: score.collections,
    costDollars: Number(results.transcripts.reduce((total, { costDollars }) => total + costDollars, 0).toFixed(2)),
    extraReads: {
      reads: score.results.reduce((total, { extraReads }) => total + extraReads.length, 0),
      requests: score.results.filter(({ extraReads }) => extraReads.length > 0).length,
    },
    met: score.met,
    model: results.model,
    requests: score.requests,
  };
  // Write keys in the order the `jsonc/sort-keys` lint rule wants, so the file passes lint as written.
  const sortKeys = (_key: string, value: unknown): unknown =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) =>
            a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0,
          ),
        )
      : value;
  writeFileSync(BASELINE_PATH, JSON.stringify({ ...baseline, measured }, sortKeys, 2) + '\n');
}

// Report against the target and the last measured, then each collection, then each miss.
const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;
const measured = baseline.measured ? `last measured ${percent(baseline.measured.met)}` : 'not yet measured';
console.log(`Met: ${percent(score.met)} of ${score.requests} (target ${percent(baseline.target.met)}, ${measured})`);
for (const [knowledge, shares] of Object.entries(score.collections)) {
  for (const [collection, share] of Object.entries(shares)) {
    const before = baseline.measured?.collections[knowledge as keyof KnowledgeEvalScore['collections']][collection];
    console.log(
      `  ${knowledge} ${collection}: ${percent(share.met)} of ${share.requests}` +
        (before ? ` (last measured ${percent(before.met)})` : ''),
    );
  }
}
for (const { extraReads, id, met, reads, searches } of score.results) {
  if (met && extraReads.length === 0) {
    continue;
  }
  console.log(
    `${met ? 'read extra' : 'missed'}: ${id}\n  searches ${JSON.stringify(searches)}` +
      `\n  reads ${JSON.stringify(reads)}` +
      (extraReads.length > 0 ? `\n  answering nothing ${JSON.stringify(extraReads)}` : ''),
  );
}
if (score.notAsked.length > 0) {
  console.log(`No transcript: ${score.notAsked.join(' ')}`);
}
