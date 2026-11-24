import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KnowledgeEvalAgentHelper } from '../knowledge-eval/knowledge-eval-agent.helper.js';
import { JourneyCheckUtility } from './journey-check.utility.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import { JourneyTranscriptHelper } from './journey-transcript.helper.js';
import type { Journey } from './journey.type.js';

/**
 * How one run of one journey went.
 */
export type JourneyResult = {
  costDollars: number;
  durationMs: number;
  /**
   * Every check the run failed; empty when it passed.
   */
  failures: string[];
  journey: string;
  runIndex: number;
  /**
   * Every search and read of octo-mcp, in order.
   */
  steps: string[];
};

/**
 * Runs a journey with a real agent: `claude -p` on the user's own sign-in, with octo-mcp as built in this repository
 * and the file and shell tools.
 */
export class JourneyRunnerHelper {
  /**
   * The longest one session may take before it is stopped.
   */
  static readonly TIMEOUT_MS = 10 * 60 * 1000;

  /**
   * @param options The most one session may spend, the model it runs on, and where each transcript is written.
   */
  constructor(private readonly options: { maxBudgetDollars: number; model: string; resultsDirectory: string }) {}

  /**
   * Runs one journey once, and checks the transcript.
   */
  async run(journey: Journey, runIndex: number): Promise<JourneyResult> {
    const workDirectory = await JourneyDirectoryUtility.createWorkDirectory(journey);
    const streamJson = await this.ask(workDirectory, journey.request);
    writeFileSync(join(this.options.resultsDirectory, `${journey.id}.${runIndex}.jsonl`), streamJson);

    const transcript = new JourneyTranscriptHelper(streamJson);
    if (transcript.apiError) {
      throw new Error(`The API refused "${journey.id}": ${transcript.apiError}!`);
    }
    return {
      costDollars: transcript.usage.costDollars,
      durationMs: transcript.durationMs,
      failures: JourneyCheckUtility.failures(journey, transcript),
      journey: journey.id,
      runIndex,
      steps: transcript.steps(),
    };
  }

  /**
   * The agent's stream-json transcript of answering `request` in `workDirectory`.
   */
  private ask(workDirectory: string, request: string): Promise<string> {
    const server = join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', 'octo-mcp', 'dist', 'run-octo-mcp.js');
    const args = [
      '--print',
      request,
      '--mcp-config',
      JSON.stringify({ mcpServers: { octo: { args: [server], command: process.execPath } } }),
      '--strict-mcp-config',
      '--setting-sources',
      'project',
      '--tools',
      'Bash,Edit,Glob,Grep,Read,Write',
      '--system-prompt',
      KnowledgeEvalAgentHelper.SYSTEM_PROMPT,
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      this.options.model,
      '--permission-mode',
      'bypassPermissions',
      '--no-session-persistence',
      // eslint-disable-next-line spellcheck/spell-checker
      '--max-budget-usd',
      String(this.options.maxBudgetDollars),
    ];
    return new Promise((resolveAsk) => {
      const child = spawn('claude', args, {
        cwd: workDirectory,
        env: JourneyDirectoryUtility.environment(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const timer = setTimeout(() => child.kill('SIGTERM'), JourneyRunnerHelper.TIMEOUT_MS);
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.on('close', () => {
        clearTimeout(timer);
        resolveAsk(output);
      });
    });
  }
}
