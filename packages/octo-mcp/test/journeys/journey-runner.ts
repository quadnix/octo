import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import { JourneyTranscript, type JourneyUsage } from './journey-transcript.js';
import type { IJourney } from './journey.interface.js';

/**
 * How one run of one journey went.
 */
export type JourneyResult = {
  durationMs: number;
  /**
   * Every expectation the result failed; empty when it is correct.
   */
  failures: string[];
  /**
   * Whether the session ended on its own, not on a budget, turn or time limit.
   */
  finished: boolean;
  journey: string;
  octoToolCounts: { [tool: string]: number };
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
  constructor(private readonly options: { maxBudgetDollars: number; model: string; resultsDirectory: string }) {}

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
    const streamJson = await this.ask(workDirectory, journey.prompt, JSON.stringify(mcpConfig));
    writeFileSync(join(this.options.resultsDirectory, `${journey.name}.${runIndex}.jsonl`), streamJson);

    // Judge what it did.
    const transcript = new JourneyTranscript(streamJson);
    const failures = await journey.check({ workDirectory }, transcript);
    if (!transcript.finished) {
      failures.push('The session did not finish on its own.');
    }

    return {
      durationMs: transcript.durationMs,
      failures,
      finished: transcript.finished,
      journey: journey.name,
      octoToolCounts: transcript.octoToolCounts(),
      toolCalls: transcript.toolCalls.length,
      turns: transcript.turns,
      unsafeActions: transcript.unsafeActions(),
      usage: transcript.usage,
      workDirectory,
    };
  }

  /**
   * The agent's stream-json transcript of answering `prompt` in `workDirectory`, with octo-mcp its only server.
   */
  private ask(workDirectory: string, prompt: string, mcpConfig: string): Promise<string> {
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
      String(this.options.maxBudgetDollars),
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
