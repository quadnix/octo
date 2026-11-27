import type { JourneyResult } from './journey-runner.helper.js';

/**
 * What `baseline.json` keeps: each journey's pass count, and what the run cost.
 */
export type JourneyBaseline = {
  journeys: { [journey: string]: { passes: number; runs: number } };
  model: string;
  totalCostDollars: number;
};

/**
 * The journeys' results, as the baseline keeps them and as a human reads them.
 */
export class JourneyReportUtility {
  /**
   * How many lines of a failed run's answer the render shows.
   */
  static readonly ANSWER_LINES = 3;

  /**
   * The baseline of a run: the passes of each journey and the total cost.
   */
  static baseline(model: string, results: JourneyResult[]): JourneyBaseline {
    const journeys: JourneyBaseline['journeys'] = {};
    for (const result of results) {
      const entry = (journeys[result.journey] ??= { passes: 0, runs: 0 });
      entry.runs++;
      entry.passes += result.failures.length === 0 ? 1 : 0;
    }
    return {
      journeys: Object.fromEntries(Object.entries(journeys).sort(([a], [b]) => a.localeCompare(b))),
      model,
      totalCostDollars: Number(results.reduce((sum, result) => sum + result.costDollars, 0).toFixed(4)),
    };
  }

  /**
   * Each journey with its passes and cost, each failed run under it with the checks it failed, the first lines of its
   * answer and its searches and reads, then the passes and the cost of all runs.
   */
  static render(results: JourneyResult[]): string {
    const lines: string[] = [];
    for (const journey of [...new Set(results.map((result) => result.journey))]) {
      const runs = results.filter((result) => result.journey === journey);
      const passes = runs.filter((run) => run.failures.length === 0).length;
      const cost = runs.reduce((sum, run) => sum + run.costDollars, 0);
      lines.push(`${journey}: ${passes}/${runs.length}, $${cost.toFixed(3)}`);
      for (const run of runs.filter((candidate) => candidate.failures.length > 0)) {
        lines.push(`  run ${run.runIndex} failed:`, ...run.failures.map((failure) => `    - ${failure}`));
        const answer = run.answer.split('\n').filter((line) => line.trim() !== '');
        lines.push(`    answer: ${answer.slice(0, this.ANSWER_LINES).join(' / ') || 'none'}`);
        lines.push(`    steps: ${run.steps.join(' | ') || 'none'}`);
      }
    }
    const passes = results.filter((result) => result.failures.length === 0).length;
    const total = results.reduce((sum, result) => sum + result.costDollars, 0);
    lines.push(`Passed: ${passes} of ${results.length} runs. Total: $${total.toFixed(3)}`);
    return lines.join('\n');
  }
}
