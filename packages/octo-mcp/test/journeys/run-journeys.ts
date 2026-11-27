/**
 * Runs every journey with a real agent, each several times, and prints how many runs passed and why the others did
 * not. A run passes when its transcript meets the journey's data, with no model judging it.
 *
 * Usage: pnpm run journeys [--runs 3] [--model claude-haiku-5-5] [--only id,id] [--maxBudgetDollars 0.15]
 * [--stopAtDollars 0.50] [--defaultSystemPrompt] [--baseline]. `--defaultSystemPrompt` leaves out the one-line system
 * prompt, so Claude Code's own applies. `--stopAtDollars` starts no run once the sessions have spent that much, $0.50
 * by default. `--baseline` writes the passes and the cost to `baseline.json`. Transcripts go to `results/<time>/`,
 * which is ignored. A run of a journey in the knowledge eval's project first records it
 * (`RecordProjectUtility.record()`; Docker must run).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { RecordProjectUtility } from '../knowledge-eval/record-project.utility.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import { JourneyReportUtility } from './journey-report.utility.js';
import { JourneyRunnerHelper } from './journey-runner.helper.js';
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
    stopAtDollars: { default: '0.50', type: 'string' },
  },
});

const journeys = JOURNEYS.filter((journey) => !values.only || values.only.split(',').includes(journey.id));
if (journeys.length === 0) {
  throw new Error(`No journey is named "${values.only}"!`);
}

// Record the knowledge eval's project, when a journey runs in it.
if (
  journeys.some(
    ({ fixture }) =>
      resolve(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, fixture) === RecordProjectUtility.PROJECT_DIRECTORY,
  )
) {
  await RecordProjectUtility.record();
}

const resultsDirectory = join(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, 'results', String(Date.now()));
mkdirSync(resultsDirectory, { recursive: true });
const runner = new JourneyRunnerHelper({
  defaultSystemPrompt: values.defaultSystemPrompt,
  maxBudgetDollars: Number(values.maxBudgetDollars),
  model: values.model,
  resultsDirectory,
});

// Run every journey the times asked, until the budget is spent.
const queue = journeys.flatMap((journey) =>
  Array.from({ length: Number(values.runs) }, (_, index) => ({ journey, runIndex: index + 1 })),
);
const results = await runner.runAll(queue, CONCURRENCY, Number(values.stopAtDollars));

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
