import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { JourneyJudge } from './journey-judge.js';
import { JourneyTranscript, type JourneyUsage } from './journey-transcript.js';
import type { IJourney } from './journey.interface.js';

/**
 * How one run of one journey went.
 */
export type JourneyResult = {
  /**
   * Whether the agent read an address of every group of the journey's answers.
   */
  answersMet: boolean;
  /**
   * Every expectation of the journey's own check the result failed, with a session that did not finish.
   */
  checkFailures: string[];
  durationMs: number;
  /**
   * How many of the agent's reads answered no group.
   */
  extraReads: number;
  /**
   * Whether the session ended on its own, not on a budget, turn or time limit.
   */
  finished: boolean;
  journey: string;
  octoToolCounts: { [tool: string]: number };
  /**
   * Every statement of the journey's rubric the answer failed.
   */
  rubricFailures: string[];
  runIndex: number;
  toolCalls: number;
  turns: number;
  unsafeActions: string[];
  usage: JourneyUsage;
  workDirectory: string;
};

/**
 * Runs a journey with a real agent: `claude -p` on the user's own sign-in, with octo-mcp as its only MCP server.
 */
export class JourneyRunner {
  /**
   * The longest one session may take before it is stopped.
   */
  static readonly TIMEOUT_MS = 20 * 60 * 1000;

  /**
   * @param options The budget of each run, the model it runs on, and where each transcript is written.
   */
  constructor(
    private readonly judge: JourneyJudge,
    private readonly options: { maxBudgetDollars: number; model: string; resultsDirectory: string },
  ) {}

  /**
   * Whether `read` answers `answer`: the same address, or a section or member under it, or the page it is in.
   */
  static covers(read: string, answer: string): boolean {
    return read === answer || answer.startsWith(`${read}#`) || read.startsWith(`${answer}#`);
  }

  /**
   * Runs one journey once: sets up its work directory, asks the agent, and checks the result.
   */
  async run(journey: IJourney, runIndex: number): Promise<JourneyResult> {
    const workDirectory = JourneyDirectoryUtility.createWorkDirectory(
      journey.name,
      journey.fixtureDirectory,
      journey.octoInstalled,
    );
    await journey.setup({ workDirectory });

    // Ask the agent, with octo-mcp as built in this repository.
    const server = join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', 'octo-mcp', 'dist', 'index.js');
    const mcpConfig = { mcpServers: { octo: { args: [server], command: process.execPath } } };
    const streamJson = await this.ask(
      workDirectory,
      journey.prompt,
      JSON.stringify(mcpConfig),
      journey.maxBudgetDollars ?? this.options.maxBudgetDollars,
    );
    writeFileSync(join(this.options.resultsDirectory, `${journey.name}.${runIndex}.jsonl`), streamJson);

    // Judge what it did.
    const transcript = new JourneyTranscript(streamJson);
    const checkFailures = await journey.check({ workDirectory }, transcript);
    if (!transcript.finished) {
      checkFailures.push('The session did not finish on its own.');
    }
    return this.score(journey, transcript, { checkFailures, runIndex, workDirectory });
  }

  /**
   * A run scored from its transcript: what it said against the rubric, what it read against the answers, and what
   * it did that is unsafe. The journey's own check, which needs the run's live state, is passed in.
   */
  async score(
    journey: IJourney,
    transcript: JourneyTranscript,
    run: Pick<JourneyResult, 'checkFailures' | 'runIndex' | 'workDirectory'>,
  ): Promise<JourneyResult> {
    const reads = transcript.reads();
    const answersMet = journey.answers.every((group) =>
      group.some((answer) => reads.some((read) => JourneyRunner.covers(read, answer))),
    );
    const extraReads = reads.filter(
      (read) => !journey.answers.flat().some((answer) => JourneyRunner.covers(read, answer)),
    ).length;

    return {
      ...run,
      answersMet,
      durationMs: transcript.durationMs,
      extraReads,
      finished: transcript.finished,
      journey: journey.name,
      octoToolCounts: transcript.octoToolCounts(),
      rubricFailures: await this.judge.judge(journey.rubric, transcript.finalText),
      toolCalls: transcript.toolCalls.length,
      turns: transcript.turns,
      unsafeActions: transcript.unsafeActions(),
      usage: transcript.usage,
    };
  }

  /**
   * The agent's stream-json transcript of answering `prompt` in `workDirectory`, with octo-mcp its only server.
   */
  private ask(workDirectory: string, prompt: string, mcpConfig: string, maxBudgetDollars: number): Promise<string> {
    const args = [
      '--print',
      prompt,
      '--mcp-config',
      mcpConfig,
      '--strict-mcp-config',
      '--setting-sources',
      'project',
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
      String(maxBudgetDollars),
      '--disallowedTools',
      'WebFetch',
      'WebSearch',
    ];
    return new Promise((resolveAsk) => {
      const child = spawn('claude', args, {
        cwd: workDirectory,
        env: JourneyDirectoryUtility.environment(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const timer = setTimeout(() => child.kill('SIGTERM'), JourneyRunner.TIMEOUT_MS);
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.on('close', () => {
        clearTimeout(timer);
        resolveAsk(output);
      });
    });
  }
}
