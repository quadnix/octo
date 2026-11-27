import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PoolUtility } from '../pool/pool.utility.js';
import { JourneyTranscriptHelper } from '../process/journey-transcript.helper.js';
import { ProcessUtility } from '../process/process.utility.js';
import { JourneyCheckUtility } from './journey-check.utility.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { Journey } from './journey.type.js';

/**
 * How one run of one journey went.
 */
export type JourneyResult = {
  /**
   * The agent's final answer, whole.
   */
  answer: string;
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
 * Runs journeys with a real agent: `claude -p` on the user's own sign-in, with octo-mcp as built in this repository
 * and the file and shell tools. The journeys and the knowledge eval's questions both run through it.
 */
export class JourneyRunnerHelper {
  /**
   * The longest one session may take before it is stopped.
   */
  static readonly TIMEOUT_MS = 10 * 60 * 1000;

  /**
   * @param options The most one session may spend, the model it runs on, where each transcript is written, and whether
   * Claude Code's own system prompt applies in place of the one-line prompt.
   */
  constructor(
    private readonly options: {
      defaultSystemPrompt: boolean;
      maxBudgetDollars: number;
      model: string;
      resultsDirectory: string;
    },
  ) {}

  /**
   * Runs each entry of `queue` once, `concurrency` sessions at a time, each session in its slot's work directory, and
   * gives the results in the queue's order. Once the sessions have spent `stopAtDollars`, no further run starts; the
   * runs already started finish, so a run can end a few sessions past it, and an entry not run has no result.
   *
   * @throws When the API refuses a session, such as at a usage limit.
   */
  async runAll(
    queue: { journey: Journey; runIndex: number }[],
    concurrency: number,
    stopAtDollars: number,
  ): Promise<JourneyResult[]> {
    const results: JourneyResult[] = [];
    let spent = 0;

    // Run the queue, a few at once, until the budget is spent.
    await PoolUtility.run(queue, concurrency, async ({ journey, runIndex }, slot) => {
      if (spent >= stopAtDollars) {
        console.error(`Not run, the budget is spent: ${journey.id} ${runIndex}.`);
        return;
      }
      console.error(`Running ${journey.id} ${runIndex}…`);
      const result = await this.run(journey, runIndex, slot);
      spent += result.costDollars;
      results.push(result);
    });

    // Put the results in the queue's order.
    const position = (result: JourneyResult): number =>
      queue.findIndex(({ journey, runIndex }) => journey.id === result.journey && runIndex === result.runIndex);
    return results.sort((a, b) => position(a) - position(b));
  }

  /**
   * The agent's stream-json transcript of answering `request` in `workDirectory`.
   */
  private async ask(workDirectory: string, request: string): Promise<string> {
    const server = join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', 'octo-mcp', 'dist', 'index.js');
    const args = ProcessUtility.claudeArguments({
      maxBudgetDollars: this.options.maxBudgetDollars,
      mcpServers: { octo: { args: [server], command: process.execPath } },
      model: this.options.model,
      prompt: request,
      systemPrompt: this.options.defaultSystemPrompt ? undefined : ProcessUtility.SYSTEM_PROMPT,
      tools: 'Bash,Edit,Glob,Grep,Read,Write',
    });
    const { stdout } = await ProcessUtility.run('claude', args, {
      cwd: workDirectory,
      env: JourneyDirectoryUtility.environment(),
      timeoutMs: JourneyRunnerHelper.TIMEOUT_MS,
    });
    return stdout;
  }

  /**
   * Runs one journey once in the work directory of `slot`, and checks the transcript.
   */
  private async run(journey: Journey, runIndex: number, slot: number): Promise<JourneyResult> {
    const workDirectory = await JourneyDirectoryUtility.createWorkDirectory(journey, slot);
    const streamJson = await this.ask(workDirectory, journey.request);
    writeFileSync(join(this.options.resultsDirectory, `${journey.id}.${runIndex}.jsonl`), streamJson);

    const transcript = new JourneyTranscriptHelper(streamJson);
    if (transcript.apiError) {
      throw new Error(`The API refused "${journey.id}": ${transcript.apiError}!`);
    }
    return {
      answer: transcript.finalText,
      costDollars: transcript.usage.costDollars,
      durationMs: transcript.durationMs,
      failures: JourneyCheckUtility.failures(journey, transcript),
      journey: journey.id,
      runIndex,
      steps: transcript.steps(),
    };
  }
}
