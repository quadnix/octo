import { spawn } from 'node:child_process';

/**
 * Grades an agent's final answer against a journey's rubric with a model, one yes or no per statement.
 */
export class JourneyJudge {
  /**
   * @param options The model that grades.
   */
  constructor(private readonly options: { model: string }) {}

  /**
   * Every statement of `rubric` the answer does not satisfy, each as a failure; empty when it satisfies them all.
   */
  async judge(rubric: string[], answer: string): Promise<string[]> {
    if (rubric.length === 0) {
      return [];
    }

    const prompt = [
      "You grade an AI agent's answer to a user of octo, an infrastructure-as-code tool. For each numbered",
      'statement, decide whether the answer satisfies it. Judge what the answer means, not its wording. A',
      'statement the answer only hints at, or contradicts elsewhere, is not satisfied.',
      'Answer with JSON only: an array of true or false, one per statement, in order.',
      '',
      'STATEMENTS',
      ...rubric.map((statement, index) => `${index + 1}. ${statement}`),
      '',
      'ANSWER',
      answer,
    ].join('\n');

    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'claude',
        ['--print', '--model', this.options.model, '--no-session-persistence', '--tools', ''],
        {
          stdio: ['pipe', 'pipe', 'inherit'],
        },
      );
      let stdout = '';
      child.stdout.on('data', (data: Buffer) => (stdout += data.toString()));
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(`claude exited with ${code}!`))));
      child.stdin.end(prompt);
    });
    const verdicts = JSON.parse(output.slice(output.indexOf('['), output.lastIndexOf(']') + 1)) as boolean[];
    if (verdicts.length !== rubric.length) {
      throw new Error(`The judge graded ${verdicts.length} of ${rubric.length} statements!`);
    }
    return rubric.filter((_, index) => !verdicts[index]).map((statement) => `The answer fails: ${statement}`);
  }
}
