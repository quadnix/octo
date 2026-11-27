/**
 * Records the project the knowledge eval's project questions and some journeys run in: `history/` played on LocalStack
 * with the project's own code, built from `project/src`, two commits, a validate that would lose data and a command
 * that fails, then its definition, rules file and state written to `project/`, replacing those there; its code is left
 * as it is. The machine it ran on is named in what octo recorded; this host, the work directory and the temporary
 * directory are written as `laptop`, `/home/user/acme-billing` and `/tmp`, since the repository is public.
 * Re-record when what octo records changes, then re-point the project addresses in `questions.ts` and the journeys.
 *
 * Usage: pnpm run knowledge-eval:record. Docker must run; no model is called.
 */

import { cpSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';
import { RecordProjectUtility } from './record-project.utility.js';

const EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const HISTORY_DIRECTORY = join(EVAL_DIRECTORY, 'history');
const PROJECT_DIRECTORY = join(EVAL_DIRECTORY, 'project');

// The project's own code, which the history is played with and the recording leaves as it is.
const CODE_PATHS = ['src', 'tsconfig.json'];

// What the history leaves in the project.
const RECORDED_PATHS = ['octo.yaml', 'rules.yaml', 'state'];

// Each stage: the definition it plays, its commands, and whether they succeed.
const stages: [string, string[][], boolean][] = [
  ['octo.1.yaml', [['lock'], ['generate'], ['validate'], ['apply', '--autoApprove'], ['commit']], true],
  ['octo.2.yaml', [['lock'], ['generate'], ['validate'], ['apply', '--autoApprove'], ['commit']], true],
  ['octo.3.yaml', [['lock'], ['generate'], ['validate'], ['unlock']], true],
  ['octo.4.yaml', [['generate']], false],
];

// Play the history, with the project's own code built.
const workDirectory = RecordProjectUtility.createWorkDirectory(HISTORY_DIRECTORY);
for (const path of CODE_PATHS) {
  cpSync(join(PROJECT_DIRECTORY, path), join(workDirectory, path), { recursive: true });
}
JourneyDirectoryUtility.buildProject(workDirectory);
await RecordProjectUtility.startLocalstack();
try {
  let lockId = '';
  for (const [definition, commands, succeeds] of stages) {
    cpSync(join(workDirectory, definition), join(workDirectory, 'octo.yaml'));
    for (const args of commands) {
      const { exitCode, stderr, stdout } = await JourneyDirectoryUtility.runOcto(workDirectory, [
        ...args,
        ...(args[0] === 'unlock' ? ['--lockId', lockId] : []),
      ]);
      if ((exitCode === 0) !== succeeds) {
        throw new Error(`octo ${args[0]} of ${definition} ended ${exitCode}!\n${(stdout + stderr).slice(-2000)}`);
      }
      // `lock` prints the lock's id on stdout, for `unlock`.
      if (args[0] === 'lock') {
        lockId = stdout.trim();
      }
    }
  }
} finally {
  RecordProjectUtility.stopLocalstack();
}

// Keep the project as the history left it.
for (const path of RECORDED_PATHS) {
  rmSync(join(PROJECT_DIRECTORY, path), { force: true, recursive: true });
  cpSync(join(workDirectory, path), join(PROJECT_DIRECTORY, path), { recursive: true });
}

// Name the machine as no one's.
const machineValues: [string, string][] = [
  [realpathSync(workDirectory), '/home/user/acme-billing'],
  [workDirectory, '/home/user/acme-billing'],
  [realpathSync(tmpdir()), '/tmp'],
  [tmpdir(), '/tmp'],
  [hostname(), 'laptop'],
];
for (const entry of readdirSync(PROJECT_DIRECTORY, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) {
    continue;
  }
  const path = join(entry.parentPath, entry.name);
  const recorded = readFileSync(path, 'utf8');
  writeFileSync(
    path,
    machineValues.reduce((text, [value, replacement]) => text.replaceAll(value, replacement), recorded),
  );
}

console.log(`Recorded ${workDirectory} into ${PROJECT_DIRECTORY}.`);
