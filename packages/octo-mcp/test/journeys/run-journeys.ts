/**
 * Runs every journey with a real agent, each several times, and prints how many runs passed and why the others did
 * not. A run passes when its transcript meets the journey's data, with no model judging it.
 *
 * Usage: pnpm run journeys [--runs 3] [--model claude-haiku-5-5] [--only id,id] [--maxBudgetDollars 0.15]
 * [--stopAtDollars 0.9] [--defaultSystemPrompt] [--baseline]. `--defaultSystemPrompt` leaves out the one-line system
 * prompt, so Claude Code's own applies. `--stopAtDollars` starts no run once the sessions have spent that much.
 * `--baseline` writes the passes and the cost to `baseline.json`. Transcripts go to `results/<time>/`, which is
 * ignored.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PoolUtility } from '../pool/pool.utility.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import { JourneyReportUtility } from './journey-report.utility.js';
import { type JourneyResult, JourneyRunnerHelper } from './journey-runner.helper.js';
import { JOURNEYS } from './journeys.js';

const CONCURRENCY = 5;

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    defaultSystemPrompt: { default: false, type: 'boolean' },
    maxBudgetDollars: { default: '0.15', type: 'string' },
    model: { default: 'claude-haiku-5-5', type: 'string' },
    only: { type: 'string' },
    runs: { default: '3', type: 'string' },
    stopAtDollars: { type: 'string' },
  },
});

const journeys = JOURNEYS.filter((journey) => !values.only || values.only.split(',').includes(journey.id));
if (journeys.length === 0) {
  throw new Error(`No journey is named "${values.only}"!`);
}

const resultsDirectory = join(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, 'results', String(Date.now()));
mkdirSync(resultsDirectory, { recursive: true });
const runner = new JourneyRunnerHelper({
  defaultSystemPrompt: values.defaultSystemPrompt,
  maxBudgetDollars: Number(values.maxBudgetDollars),
  model: values.model,
  resultsDirectory,
});

// Run every journey the times asked, a few at once, until the budget is spent.
const queue = journeys.flatMap((journey) =>
  Array.from({ length: Number(values.runs) }, (_, index) => ({ journey, runIndex: index + 1 })),
);
const results: JourneyResult[] = [];
let spent = 0;
await PoolUtility.run(queue, CONCURRENCY, async (next) => {
  if (values.stopAtDollars && spent >= Number(values.stopAtDollars)) {
    console.error(`Not run, the budget is spent: ${next.journey.id} ${next.runIndex}.`);
    return;
  }
  console.error(`Running ${next.journey.id} (${next.runIndex}/${values.runs})…`);
  const result = await runner.run(next.journey, next.runIndex);
  spent += result.costDollars;
  results.push(result);
});
results.sort(
  (a, b) =>
    journeys.findIndex((j) => j.id === a.journey) - journeys.findIndex((j) => j.id === b.journey) ||
    a.runIndex - b.runIndex,
);

// Report.
writeFileSync(join(resultsDirectory, 'results.json'), JSON.stringify(results, null, 2));
if (values.baseline) {
  writeFileSync(
    join(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, 'baseline.json'),
    JSON.stringify(JourneyReportUtility.baseline(values.model, results), null, 2) + '\n',
  );
}
console.log(JourneyReportUtility.render(results));
console.log(`\nTranscripts: ${resultsDirectory}`);
