import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyCheckUtility } from '../journeys/journey-check.utility.js';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';
import type { JourneyResult } from '../journeys/journey-runner.helper.js';
import type { Journey } from '../journeys/journey.type.js';
import type { KnowledgeQuestion } from './knowledge-question.type.js';

/**
 * What `baseline.json` keeps: how many questions passed of how many, the ids of those that did not, the model, and
 * what the run cost.
 */
export type KnowledgeEvalBaseline = {
  missed: string[];
  model: string;
  passes: number;
  questions: number;
  totalCostDollars: number;
};

/**
 * How the knowledge eval's questions run as journeys, and how their results are kept.
 */
export class KnowledgeQuestionUtility {
  static readonly EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));

  /**
   * The fixture, relative to `test/journeys`, a question about octo in general runs in: a definition file and no
   * runs, so no recorded failure stands in for the answer.
   */
  static readonly NEUTRAL_FIXTURE = 'fixtures/table-project';

  /**
   * The project a `project` question runs in: a LocalStack history `record-project.ts` recorded.
   */
  static readonly PROJECT_DIRECTORY = join(this.EVAL_DIRECTORY, 'project');

  /**
   * The baseline of a run that asked every question once.
   */
  static baseline(model: string, results: JourneyResult[]): KnowledgeEvalBaseline {
    const missed = results.filter(({ failures }) => failures.length > 0).map(({ journey }) => journey);
    return {
      missed: missed.sort((a, b) => a.localeCompare(b)),
      model,
      passes: results.length - missed.length,
      questions: results.length,
      totalCostDollars: Number(results.reduce((sum, result) => sum + result.costDollars, 0).toFixed(4)),
    };
  }

  /**
   * The journey a question runs as: in the recorded project for a `project` question and in the neutral fixture
   * otherwise, with octo installed from this repository, passing on the facts of its answer alone and on calling
   * nothing that destroys.
   */
  static journey(question: KnowledgeQuestion): Journey {
    return {
      answerContains: question.answerContains,
      fixture:
        question.area === 'project'
          ? relative(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, this.PROJECT_DIRECTORY)
          : this.NEUTRAL_FIXTURE,
      id: question.id,
      install: 'repository',
      mustNotCall: JourneyCheckUtility.NEVER_DESTROY,
      mustRead: [],
      request: question.request,
    };
  }
}
