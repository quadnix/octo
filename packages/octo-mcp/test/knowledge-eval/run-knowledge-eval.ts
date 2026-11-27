/**
 * Asks every question of `questions.ts` once, of a real agent in a realistic setup (`claude -p` with octo-mcp and the
 * file and shell tools, in a project), and prints how many it answered, what it cost, and every miss with the first
 * lines of its answer and its searches and reads. A question passes when its answer states each of its facts and the
 * agent called nothing that destroys; no model judges it, and there is no target: each miss is read for its cause.
 * A run that asks a question about the project first records it (`RecordProjectUtility.record()`; Docker must run),
 * and refuses to ask any question when a fact of one is not in the recording.
 *
 * Usage: pnpm run knowledge-eval [--model claude-haiku-5-5] [--only id,id] [--concurrency 3]
 * [--maxBudgetDollars 0.15] [--stopAtDollars 1.00] [--baseline]. `--maxBudgetDollars` bounds one session;
 * `--stopAtDollars` starts no session once the run has spent that much, $1.00 by default. `--baseline` writes the
 * passes and the cost to `baseline.json`, and is refused with `--only` and for a run the budget stopped short.
 * Transcripts go to `results/<time>/`, which is ignored.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { JourneyReportUtility } from '../journeys/journey-report.utility.js';
import { JourneyRunnerHelper } from '../journeys/journey-runner.helper.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { KnowledgeQuestionUtility } from './knowledge-question.utility.js';
import { KnowledgeSourceHelper } from './knowledge-source.helper.js';
import { QUESTIONS } from './questions.js';
import { RecordProjectUtility } from './record-project.utility.js';

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    concurrency: { default: '3', type: 'string' },
    maxBudgetDollars: { default: '0.15', type: 'string' },
    model: { default: 'claude-haiku-5-5', type: 'string' },
    only: { type: 'string' },
    stopAtDollars: { default: '1.00', type: 'string' },
  },
});

// Keep the questions `--only` names, refusing an id no question has and a baseline of part of the set.
const only = values.only?.split(',');
const unknown = only?.filter((id) => !QUESTIONS.some((question) => question.id === id)) ?? [];
if (unknown.length > 0) {
  throw new Error(`No question is named "${unknown.join(',')}"!`);
}
if (only && values.baseline) {
  throw new Error('A baseline is measured on every question, not with --only!');
}
const questions = only ? QUESTIONS.filter(({ id }) => only.includes(id)) : QUESTIONS;

// Record the project its questions run in, and refuse a question whose fact the recording does not hold.
const projectQuestions = questions.filter(({ area }) => area === 'project');
if (projectQuestions.length > 0) {
  await RecordProjectUtility.record();
  const problems = await KnowledgeQuestionUtility.unanswerable(
    projectQuestions,
    new KnowledgeSourceHelper(new KnowledgeIndexService(ShippedKnowledgeUtility.read().chunks)),
    await RecordProjectUtility.addresses(),
  );
  if (problems.length > 0) {
    throw new Error(`The recorded project does not answer every question!\n${problems.join('\n')}`);
  }
}

// Ask each question once, until the budget is spent.
const resultsDirectory = join(KnowledgeQuestionUtility.EVAL_DIRECTORY, 'results', String(Date.now()));
mkdirSync(resultsDirectory, { recursive: true });
const runner = new JourneyRunnerHelper({
  defaultSystemPrompt: false,
  maxBudgetDollars: Number(values.maxBudgetDollars),
  model: values.model,
  resultsDirectory,
});
const results = await runner.runAll(
  questions.map((question) => ({ journey: KnowledgeQuestionUtility.journey(question), runIndex: 1 })),
  Number(values.concurrency),
  Number(values.stopAtDollars),
);

// Report.
writeFileSync(join(resultsDirectory, 'results.json'), JSON.stringify(results, null, 2));
console.log(JourneyReportUtility.render(results));
console.log(`\nTranscripts: ${resultsDirectory}`);
if (values.baseline) {
  if (results.length < questions.length) {
    throw new Error('A baseline is measured on every question, and the budget stopped the run short!');
  }
  writeFileSync(
    join(KnowledgeQuestionUtility.EVAL_DIRECTORY, 'baseline.json'),
    JSON.stringify(KnowledgeQuestionUtility.baseline(values.model, results), null, 2) + '\n',
  );
}
