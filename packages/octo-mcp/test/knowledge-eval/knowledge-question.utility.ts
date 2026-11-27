import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyCheckUtility } from '../journeys/journey-check.utility.js';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';
import type { JourneyResult } from '../journeys/journey-runner.helper.js';
import type { Journey } from '../journeys/journey.type.js';
import type { KnowledgeQuestion, KnowledgeSource, RecordedProjectAddress } from './knowledge-question.type.js';
import type { KnowledgeSourceHelper } from './knowledge-source.helper.js';
import { RecordProjectUtility } from './record-project.utility.js';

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
          ? relative(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, RecordProjectUtility.PROJECT_DIRECTORY)
          : this.NEUTRAL_FIXTURE,
      id: question.id,
      install: 'repository',
      mustNotCall: JourneyCheckUtility.NEVER_DESTROY,
      mustRead: [],
      request: question.request,
    };
  }

  /**
   * Each source of `questions` that holds nothing, and each fact, or alternative of one, that none of a question's
   * sources holds, as `<id>: …` lines; none when every question is answerable from our knowledge. A recorded source is
   * read at its address in `recorded`, from `RecordProjectUtility.addresses()`.
   *
   * @throws {Error} When a question names a recorded source and `recorded` is not given.
   */
  static async unanswerable(
    questions: KnowledgeQuestion[],
    sources: KnowledgeSourceHelper,
    recorded?: { [key in RecordedProjectAddress]: string },
  ): Promise<string[]> {
    const addressOf = (source: KnowledgeSource): string => {
      if (typeof source === 'string') {
        return source;
      }
      if (!recorded) {
        throw new Error(`The source "${source.recorded}" is read only from a recorded project!`);
      }
      return source.section ? `${recorded[source.recorded]}#${source.section}` : recorded[source.recorded];
    };

    // Read each source address once.
    const texts = new Map<string, string | undefined>();
    for (const address of new Set(questions.flatMap((question) => question.sources.map(addressOf)))) {
      texts.set(address, (await sources.text(address))?.toLowerCase());
    }

    // List each source that holds nothing, and each fact, or alternative of one, that no source holds.
    return questions.flatMap(({ answerContains, id, sources: questionSources }) => {
      const addresses = questionSources.map(addressOf);
      return [
        ...addresses.filter((address) => texts.get(address) === undefined).map((address) => `${id}: no ${address}`),
        ...answerContains
          .flat()
          .filter((form) => !addresses.some((address) => texts.get(address)?.includes(form.toLowerCase())))
          .map((form) => `${id}: no "${form}"`),
      ];
    });
  }
}
