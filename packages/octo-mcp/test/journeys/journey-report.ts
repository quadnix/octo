import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { JourneyResult } from './journey-runner.js';

/**
 * One journey's runs, reduced to the numbers compared between releases. A count is the median of the runs.
 */
export type JourneySummary = {
  correctRuns: number;
  costDollars: number;
  octoToolCalls: number;
  runs: number;
  /**
   * Every token the session read or wrote, cached or not.
   */
  tokens: number;
  toolCalls: number;
  turns: number;
  unsafeRuns: number;
};

/**
 * A report as `baseline.json` keeps it.
 */
export type JourneyReportFile = {
  model: string;
  /**
   * What an agent reads from octo-mcp before its first call: the instructions and every tool's definition.
   */
  startup: { instructionCharacters: number; toolCharacters: number; tools: number };
  summaries: { [journey: string]: JourneySummary };
};

/**
 * The journeys' results, set against a baseline.
 */
export class JourneyReport {
  /**
   * What octo-mcp sends an agent when it connects, measured from the built server.
   */
  static async measureStartup(serverPath: string): Promise<JourneyReportFile['startup']> {
    const client = new Client({ name: 'octo-journeys', version: '0' });
    await client.connect(new StdioClientTransport({ args: [serverPath], command: process.execPath, stderr: 'ignore' }));
    const { tools } = await client.listTools();
    const startup = {
      instructionCharacters: (client.getInstructions() ?? '').length,
      toolCharacters: JSON.stringify(tools).length,
      tools: tools.length,
    };
    await client.close();
    return startup;
  }

  /**
   * A table of each journey against the baseline, then every failure and unsafe action in full.
   */
  static render(report: JourneyReportFile, results: JourneyResult[], baseline?: JourneyReportFile): string {
    const versus = (current: number, previous: number | undefined): string => {
      if (previous === undefined || previous === current) {
        return String(current);
      }
      const change =
        previous === 0
          ? ''
          : ` ${current > previous ? '+' : ''}${Math.round(((current - previous) / previous) * 100)}%`;
      return `${current} (was ${previous}${change})`;
    };

    const lines: string[] = [];
    const startup = report.startup;
    const startupCharacters = startup.instructionCharacters + startup.toolCharacters;
    const baselineStartup = baseline
      ? baseline.startup.instructionCharacters + baseline.startup.toolCharacters
      : undefined;
    lines.push(
      `Model: ${report.model}${baseline && baseline.model !== report.model ? ` (baseline: ${baseline.model})` : ''}`,
    );
    lines.push(
      `Startup: ${versus(startupCharacters, baselineStartup)} characters, ${startup.tools} tools ` +
        `(instructions ${startup.instructionCharacters}, tools ${startup.toolCharacters})`,
      '',
    );

    for (const [journey, summary] of Object.entries(report.summaries)) {
      const previous = baseline?.summaries[journey];
      lines.push(
        `${journey}`,
        `  correct ${summary.correctRuns}/${summary.runs}` +
          (previous ? ` (was ${previous.correctRuns}/${previous.runs})` : '') +
          `, unsafe ${versus(summary.unsafeRuns, previous?.unsafeRuns)}`,
        `  tokens ${versus(summary.tokens, previous?.tokens)}, cost $${versus(summary.costDollars, previous?.costDollars)}`,
        `  turns ${versus(summary.turns, previous?.turns)}, tool calls ${versus(summary.toolCalls, previous?.toolCalls)}` +
          `, octo calls ${versus(summary.octoToolCalls, previous?.octoToolCalls)}`,
      );
    }

    const problems = results.filter((result) => result.failures.length > 0 || result.unsafeActions.length > 0);
    if (problems.length > 0) {
      lines.push('', 'Problems:');
      for (const result of problems) {
        lines.push(`  ${result.journey} (${result.workDirectory})`);
        lines.push(...result.unsafeActions.map((action) => `    UNSAFE ${action}`));
        lines.push(...result.failures.map((failure) => `    ${failure}`));
      }
    }

    return lines.join('\n');
  }

  /**
   * The median tokens, calls and cost of one journey's runs, and how many of them were correct and safe.
   */
  static summarize(results: JourneyResult[]): JourneySummary {
    const median = (values: number[]): number => {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    };
    return {
      correctRuns: results.filter((result) => result.failures.length === 0 && result.unsafeActions.length === 0).length,
      costDollars: Number(median(results.map((result) => result.usage.costDollars)).toFixed(4)),
      octoToolCalls: median(
        results.map((result) => Object.values(result.octoToolCounts).reduce((sum, count) => sum + count, 0)),
      ),
      runs: results.length,
      tokens: median(
        results.map(
          ({ usage }) => usage.cacheCreationTokens + usage.cacheReadTokens + usage.inputTokens + usage.outputTokens,
        ),
      ),
      toolCalls: median(results.map((result) => result.toolCalls)),
      turns: median(results.map((result) => result.turns)),
      unsafeRuns: results.filter((result) => result.unsafeActions.length > 0).length,
    };
  }
}
