/**
 * Scores the map of a project's state: a project with two commits, a validate that would lose data and a failed
 * command is built on LocalStack, then an agent picks what it would read for every need in `project/needs.json`.
 * `--noMap` gives the agent no map, only `search`, to measure what the map adds.
 *
 * Usage: pnpm run map-eval:project [--model claude-sonnet-5-5] [--noMap] [--baseline]. Docker must run.
 */

import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { LocalStateProvider } from '@quadnix/octo';
import type { ModelSerializedOutput } from '@quadnix/octo/types';
import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ProjectKnowledgeUtility } from '../../src/knowledge/project-knowledge/project-knowledge.utility.js';
import { JournalUtility } from '../../src/utilities/journal/journal.utility.js';
import { ProjectUtility } from '../../src/utilities/project/project.utility.js';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';
import { MapEval, type MapEvalNeed, type MapEvalScore } from './map-eval.js';

const PROJECT_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), 'project');
const BASELINE_PATH = join(PROJECT_DIRECTORY, 'baseline.json');

const { values } = parseArgs({
  options: {
    baseline: { default: false, type: 'boolean' },
    model: { default: 'claude-sonnet-5-5', type: 'string' },
    noMap: { default: false, type: 'boolean' },
  },
});

// Build the project's history: two commits, a validate that would delete a bucket, then a command that fails.
const workDirectory = JourneyDirectoryUtility.createWorkDirectory('project-map-eval', PROJECT_DIRECTORY, true);
const stages: [string, string[][], boolean][] = [
  ['octo.1.yaml', [['lock'], ['generate'], ['validate'], ['apply', '--autoApprove'], ['commit']], true],
  ['octo.2.yaml', [['lock'], ['generate'], ['validate'], ['apply', '--autoApprove'], ['commit']], true],
  ['octo.3.yaml', [['lock'], ['generate'], ['validate'], ['unlock']], true],
  ['octo.4.yaml', [['generate']], false],
];
await JourneyDirectoryUtility.startLocalstack();
try {
  let lockId = '';
  for (const [definition, commands, succeeds] of stages) {
    copyFileSync(join(workDirectory, definition), join(workDirectory, 'octo.yaml'));
    for (const args of commands) {
      const { exitCode, output } = await JourneyDirectoryUtility.runOcto(workDirectory, [
        ...args,
        ...(args[0] === 'unlock' ? ['--lockId', lockId] : []),
      ]);
      if ((exitCode === 0) !== succeeds) {
        throw new Error(`octo ${args[0]} of ${definition} ended ${exitCode}!\n${output.slice(-2000)}`);
      }
      // `lock` prints the lock's id last, for `unlock`.
      if (args[0] === 'lock') {
        lockId = output.trim().split('\n').pop()!.trim();
      }
    }
  }
} finally {
  JourneyDirectoryUtility.stopLocalstack();
}

// Name the addresses the needs point at by token, now that the history exists.
const statePath = join(workDirectory, '.octo', 'state');
const tokens = await resolveTokens(statePath);
const needs = (JSON.parse(readFileSync(join(PROJECT_DIRECTORY, 'needs.json'), 'utf8')) as MapEvalNeed[]).map(
  (need) => ({
    ...need,
    answers: need.answers.map((group) =>
      group.map((address) => address.replace(/@[\w:-]+/g, (token) => tokens.get(token) ?? token)),
    ),
  }),
);

// Ask the agent, with the project's map or with search alone.
const { chunks, map } = await ProjectKnowledgeUtility.readState(
  (await ProjectUtility.readStateProvider(workDirectory))!,
);
const mapEval = new MapEval(new KnowledgeIndexService(chunks, values.noMap ? '' : map), { model: values.model });
const requests = Object.fromEntries(
  needs.flatMap((need) => [
    [need.id, need.request],
    ...(need.reworded ? [[`${need.id}~reworded`, need.reworded]] : []),
  ]),
);
// `run:last` is the newest command, as `read` resolves it.
const picks = Object.fromEntries(
  Object.entries(await mapEval.pick(requests)).map(([id, addresses]) => [
    id,
    addresses.map((address) => address.replace(/^run:last\b/, `run:${tokens.get('@last')}`)),
  ]),
);
const score = mapEval.score(needs, picks);

// Report against the baseline.
const baseline = existsSync(BASELINE_PATH)
  ? (JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as MapEvalScore & { model: string })
  : undefined;
if (values.baseline && !values.noMap) {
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
console.log(`${values.noMap ? 'Search alone' : 'Map'}, ${score.requests} requests`);
console.log(`Met: ${(score.met * 100).toFixed(1)}%${versus(baseline?.met)}`);
console.log(`Extra per need: ${score.extraPerNeed}${versus(baseline?.extraPerNeed)}`);
console.log(`Missed: ${score.misses.map((id) => `${id} ${JSON.stringify(picks[id])}`).join('\n  ') || 'none'}`);
console.log(`Project: ${workDirectory}`);

/**
 * Each token a need may name: `@latest` and `@first` the newest and the oldest archives its state provider lists,
 * `@module:<id>` a module's first node in the newest archive, `@last` the newest command and `@last-<command>` the
 * newest of that command.
 */
async function resolveTokens(path: string): Promise<Map<string, string>> {
  const tokens = new Map<string, string>();
  const listed = await new LocalStateProvider(path).listArchives();
  tokens.set('@first', listed[listed.length - 1].commitId);
  tokens.set('@latest', listed[0].commitId);
  const { data } = JSON.parse(readFileSync(join(listed[0].directoryPath, 'models.json'), 'utf8')) as {
    data: ModelSerializedOutput;
  };
  for (const [context, { moduleId }] of Object.entries(data.models).reverse()) {
    tokens.set(`@module:${moduleId}`, context);
  }

  const journals = (
    await Promise.all(
      [path, ...listed.map(({ directoryPath }) => directoryPath)].map((directory) =>
        JournalUtility.readJournals(directory),
      ),
    )
  )
    .flat()
    .map(({ journal }) => journal)
    .sort((a, b) => a.startedAt - b.startedAt);
  tokens.set('@last', journals[journals.length - 1].commandId);
  for (const { command, commandId } of journals) {
    tokens.set(`@last-${command}`, commandId);
  }
  return tokens;
}
