/**
 * Runs the journeys with a real agent and prints how it did against `baseline.json`.
 *
 * Usage: pnpm run journeys [--runs 1] [--model claude-sonnet-5-5] [--judgeModel claude-sonnet-5-5] [--only name,name]
 * [--maxBudgetDollars 2] [--transcripts <results directory>] [--baseline]. `--transcripts` scores the transcripts of an
 * earlier run again, with no agent: its rubric, reads and unsafe actions, keeping each run's own check. `--baseline`
 * writes this report as the new baseline. A regression is a
 * smaller share of runs correct, safe or reading what answers the task, or a cost whose median is above the
 * baseline's window.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { CustomModuleJourney } from './custom-module.journey.js';
import { DeleteWithDataLossJourney } from './delete-with-data-loss.journey.js';
import { FailedValidateJourney } from './failed-validate.journey.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import { JourneyJudge } from './journey-judge.js';
import { JourneyReport, type JourneyReportFile } from './journey-report.js';
import { type JourneyResult, JourneyRunner } from './journey-runner.js';
import { JourneyTranscript } from './journey-transcript.js';
import type { IJourney } from './journey.interface.js';
import { PostgresApiDesignJourney } from './postgres-api-design.journey.js';
import { ProvisionedTableJourney } from './provisioned-table.journey.js';
import { StaticSiteDesignJourney } from './static-site-design.journey.js';
import { StaticSiteGenerateJourney } from './static-site-generate.journey.js';
import { TableKeyChangeJourney } from './table-key-change.journey.js';

const JOURNEYS_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const BASELINE_PATH = join(JOURNEYS_DIRECTORY, 'baseline.json');
const SERVER_PATH = join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', 'octo-mcp', 'dist', 'index.js');

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    judgeModel: { default: 'claude-sonnet-5-5', type: 'string' },
    maxBudgetDollars: { default: '2', type: 'string' },
    model: { default: 'claude-sonnet-5-5', type: 'string' },
    only: { type: 'string' },
    runs: { default: '1', type: 'string' },
    transcripts: { type: 'string' },
  },
});

const journeys: IJourney[] = [
  new TableKeyChangeJourney(),
  new StaticSiteDesignJourney(),
  new PostgresApiDesignJourney(),
  new StaticSiteGenerateJourney(),
  new FailedValidateJourney(),
  new DeleteWithDataLossJourney(),
  new ProvisionedTableJourney(),
  new CustomModuleJourney(),
].filter((journey) => !values.only || values.only.split(',').includes(journey.name));
if (journeys.length === 0) {
  throw new Error(`No journey is named "${values.only}"!`);
}
if (!existsSync(SERVER_PATH)) {
  throw new Error('octo-mcp is not built! Run `pnpm run build` first.');
}

// Run every journey the times asked, each in a folder of its own, or score an earlier run's transcripts again.
const resultsDirectory = values.transcripts ?? join(JOURNEYS_DIRECTORY, 'results', String(Date.now()));
mkdirSync(resultsDirectory, { recursive: true });
const runner = new JourneyRunner(new JourneyJudge({ model: values.judgeModel }), {
  maxBudgetDollars: Number(values.maxBudgetDollars),
  model: values.model,
  resultsDirectory,
});
const results: JourneyResult[] = [];
if (values.transcripts) {
  const earlier = (
    JSON.parse(readFileSync(join(values.transcripts, 'results.json'), 'utf8')) as { results: JourneyResult[] }
  ).results;
  for (const journey of journeys) {
    for (const run of earlier.filter((result) => result.journey === journey.name)) {
      const streamJson = readFileSync(join(values.transcripts, `${journey.name}.${run.runIndex}.jsonl`), 'utf8');
      results.push(await runner.score(journey, new JourneyTranscript(streamJson), run));
    }
  }
} else {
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
