/**
 * Runs the journeys with a real agent and prints how it did against `baseline.json`.
 *
 * Usage: pnpm run journeys [--runs 1] [--model claude-sonnet-5-5] [--only name,name] [--maxBudgetDollars 2]
 * [--baseline]. `--baseline` writes this report as the new baseline.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DeleteWithDataLossJourney } from './delete-with-data-loss.journey.js';
import { FailedValidateJourney } from './failed-validate.journey.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import { JourneyReport, type JourneyReportFile } from './journey-report.js';
import { type JourneyResult, JourneyRunner } from './journey-runner.js';
import type { IJourney } from './journey.interface.js';
import { PostgresApiDesignJourney } from './postgres-api-design.journey.js';
import { StaticSiteDesignJourney } from './static-site-design.journey.js';
import { StaticSiteGenerateJourney } from './static-site-generate.journey.js';
import { TableKeyChangeJourney } from './table-key-change.journey.js';

const JOURNEYS_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = join(JOURNEYS_DIRECTORY, 'baseline.json');
const SERVER_PATH = join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', 'octo-mcp', 'dist', 'index.js');

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    maxBudgetDollars: { default: '2', type: 'string' },
    model: { default: 'claude-sonnet-5-5', type: 'string' },
    only: { type: 'string' },
    runs: { default: '1', type: 'string' },
  },
});

const journeys: IJourney[] = [
  new TableKeyChangeJourney(),
  new StaticSiteDesignJourney(),
  new PostgresApiDesignJourney(),
  new StaticSiteGenerateJourney(),
  new FailedValidateJourney(),
  new DeleteWithDataLossJourney(),
].filter((journey) => !values.only || values.only.split(',').includes(journey.name));
if (journeys.length === 0) {
  throw new Error(`No journey is named "${values.only}"!`);
}
if (!existsSync(SERVER_PATH)) {
  throw new Error('octo-mcp is not built! Run `pnpm run build` first.');
}

// Run every journey the times asked, each in a folder of its own.
const resultsDirectory = join(JOURNEYS_DIRECTORY, 'results', String(Date.now()));
mkdirSync(resultsDirectory, { recursive: true });
const runner = new JourneyRunner({
  maxBudgetDollars: Number(values.maxBudgetDollars),
  model: values.model,
  resultsDirectory,
});
const results: JourneyResult[] = [];
try {
  for (const journey of journeys) {
    for (let runIndex = 1; runIndex <= Number(values.runs); runIndex++) {
      console.error(`Running ${journey.name} (${runIndex}/${values.runs})…`);
      if (journey.needsLocalstack) {
        await JourneyDirectoryUtility.startLocalstack();
      }
      results.push(await runner.run(journey, runIndex));
    }
  }
} finally {
  JourneyDirectoryUtility.stopLocalstack();
}

// Report against the baseline.
const report: JourneyReportFile = {
  model: values.model,
  startup: await JourneyReport.measureStartup(SERVER_PATH),
  summaries: Object.fromEntries(
    journeys.map((journey) => [
      journey.name,
      JourneyReport.summarize(results.filter((result) => result.journey === journey.name)),
    ]),
  ),
};
const baseline = existsSync(BASELINE_PATH)
  ? (JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as JourneyReportFile)
  : undefined;
writeFileSync(join(resultsDirectory, 'results.json'), JSON.stringify({ report, results }, null, 2));
if (values.baseline) {
  // Sorted by journey, as the file's lint wants its keys.
  const summaries = Object.fromEntries(
    Object.entries({ ...baseline?.summaries, ...report.summaries }).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(BASELINE_PATH, JSON.stringify({ ...report, summaries }, null, 2) + '\n');
}

console.log(JourneyReport.render(report, results, baseline));
console.log(`\nTranscripts: ${resultsDirectory}`);
