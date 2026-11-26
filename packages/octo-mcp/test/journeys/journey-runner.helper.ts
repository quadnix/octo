import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JourneyTranscriptHelper } from '../process/journey-transcript.helper.js';
import { ProcessUtility } from '../process/process.utility.js';
import { JourneyCheckUtility } from './journey-check.utility.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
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
}
