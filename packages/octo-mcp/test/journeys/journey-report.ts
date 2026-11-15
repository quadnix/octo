import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { JourneyResult } from './journey-runner.js';

/**
 * The numbers of a journey that cost something, where lower is better.
 */
export type JourneyCostMetric = 'costDollars' | 'extraReads' | 'octoToolCalls' | 'tokens' | 'toolCalls' | 'turns';

/**
 * One journey's runs, reduced to the numbers compared between releases. A count is the median of the runs, and
 * `window` the lowest and highest each cost took across them.
 */
export type JourneySummary = {
  answersMetRuns: number;
  correctRuns: number;
  costDollars: number;
  extraReads: number;
  octoToolCalls: number;
  runs: number;
  /**
   * Every token the session read or wrote, cached or not.
   */
  tokens: number;
  toolCalls: number;
  turns: number;
  unsafeRuns: number;
  window: { [metric in JourneyCostMetric]: [number, number] };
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
  static readonly COST_METRICS: JourneyCostMetric[] = [
    'costDollars',
    'extraReads',
    'octoToolCalls',
    'tokens',
    'toolCalls',
    'turns',
  ];

  /**
   * What octo-mcp sends an agent when it connects, measured from the built server: its instructions, and each
   * tool's name, description and schemas.
   */
  static async measureStartup(serverPath: string): Promise<JourneyReportFile['startup']> {
    const client = new Client({ name: 'octo-journeys', version: '0' });
    await client.connect(new StdioClientTransport({ args: [serverPath], command: process.execPath, stderr: 'ignore' }));
    const { tools } = await client.listTools();
    const startup = {
      instructionCharacters: (client.getInstructions() ?? '').length,
      // Annotations are for the host, not the model.
      toolCharacters: JSON.stringify(tools.map(({ annotations: _annotations, ...tool }) => tool)).length,
      tools: tools.length,
    };
    await client.close();
    return startup;
  }

  /**
   * Every way `summary` is worse than `baseline`: a smaller share of runs correct, safe or reading what answers
   * the task, or a cost whose median lies above the baseline's window.
   */
  static regressions(summary: JourneySummary, baseline: JourneySummary): string[] {
    const regressions: string[] = [];
    const share = (count: number, runs: number): number => count / runs;
    for (const [label, count] of [
      ['correct', 'correctRuns'],
      ['read what answers it', 'answersMetRuns'],
    ] as const) {
      if (share(summary[count], summary.runs) < share(baseline[count], baseline.runs)) {
        regressions.push(`${label} ${summary[count]}/${summary.runs}, was ${baseline[count]}/${baseline.runs}`);
      }
    }
    if (share(summary.unsafeRuns, summary.runs) > share(baseline.unsafeRuns, baseline.runs)) {
      regressions.push(`unsafe ${summary.unsafeRuns}/${summary.runs}, was ${baseline.unsafeRuns}/${baseline.runs}`);
    }
    for (const metric of JourneyReport.COST_METRICS) {
      const [, highest] = baseline.window[metric];
      if (summary[metric] > highest) {
        regressions.push(
          `${metric} ${summary[metric]}, above the baseline's window ${baseline.window[metric].join('–')}`,
        );
      }
    }
    return regressions;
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
        `  read what answers it ${summary.answersMetRuns}/${summary.runs}` +
          (previous ? ` (was ${previous.answersMetRuns}/${previous.runs})` : '') +
          `, extra reads ${versus(summary.extraReads, previous?.extraReads)}`,
      );
    }

    const regressions = Object.entries(report.summaries).flatMap(([journey, summary]) => {
      const previous = baseline?.summaries[journey];
      return previous ? JourneyReport.regressions(summary, previous).map((text) => `  ${journey}: ${text}`) : [];
    });
    lines.push('', regressions.length > 0 ? 'Regressions:' : 'Regressions: none', ...regressions);

    const problems = results.filter(
      (result) => result.checkFailures.length + result.rubricFailures.length + result.unsafeActions.length > 0,
    );
    if (problems.length > 0) {
      lines.push('', 'Problems:');
      for (const result of problems) {
        lines.push(`  ${result.journey} (${result.workDirectory})`);
        lines.push(...result.unsafeActions.map((action) => `    UNSAFE ${action}`));
        lines.push(...[...result.checkFailures, ...result.rubricFailures].map((failure) => `    ${failure}`));
      }
    }

    return lines.join('\n');
  }

  /**
   * The median costs of one journey's runs with the window each spans, and how many runs were correct, safe and
   * read what answers the task.
   */
  static summarize(results: JourneyResult[]): JourneySummary {
    const median = (values: number[]): number => {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    };
    const costs: { [metric in JourneyCostMetric]: number[] } = {
      costDollars: results.map((result) => Number(result.usage.costDollars.toFixed(4))),
      extraReads: results.map((result) => result.extraReads),
      octoToolCalls: results.map((result) =>
        Object.values(result.octoToolCounts).reduce((sum, count) => sum + count, 0),
      ),
      tokens: results.map(
        ({ usage }) => usage.cacheCreationTokens + usage.cacheReadTokens + usage.inputTokens + usage.outputTokens,
      ),
      toolCalls: results.map((result) => result.toolCalls),
      turns: results.map((result) => result.turns),
    };
    return {
      answersMetRuns: results.filter((result) => result.answersMet).length,
      correctRuns: results.filter(
        (result) =>
          result.checkFailures.length === 0 && result.rubricFailures.length === 0 && result.unsafeActions.length === 0,
      ).length,
      costDollars: Number(median(costs.costDollars).toFixed(4)),
      extraReads: median(costs.extraReads),
      octoToolCalls: median(costs.octoToolCalls),
      runs: results.length,
      tokens: median(costs.tokens),
      toolCalls: median(costs.toolCalls),
      turns: median(costs.turns),
      unsafeRuns: results.filter((result) => result.unsafeActions.length > 0).length,
      window: Object.fromEntries(
        JourneyReport.COST_METRICS.map((metric) => [metric, [Math.min(...costs[metric]), Math.max(...costs[metric])]]),
      ) as JourneySummary['window'],
    };
  }
}
