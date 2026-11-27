import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { JourneyCheckUtility } from '../journeys/journey-check.utility.js';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';
import type { JourneyResult } from '../journeys/journey-runner.helper.js';
import type { KnowledgeQuestion } from './knowledge-question.type.js';
import { KnowledgeQuestionUtility } from './knowledge-question.utility.js';
import { RecordProjectUtility } from './record-project.utility.js';

const question: KnowledgeQuestion = {
  answerContains: ['allowDestroy'],
  area: 'lifecycle',
  id: 'sample',
  request: 'How do I delete a bucket?',
  sources: ['/docs/using-octo/destroying-infrastructure'],
};

const resultOf = (journey: string, failures: string[], costDollars: number): JourneyResult => ({
  answer: '',
  costDollars,
  durationMs: 0,
  failures,
  journey,
  runIndex: 1,
  steps: [],
});

describe('KnowledgeQuestionUtility UT', () => {
  describe('baseline()', () => {
    it('should count the passes and list the misses by id', () => {
      const results = [resultOf('b', ['The answer lacks "x".'], 0.01), resultOf('a', [], 0.02), resultOf('c', [], 0)];

      expect(KnowledgeQuestionUtility.baseline('claude-haiku-5-5', results)).toEqual({
        missed: ['b'],
        model: 'claude-haiku-5-5',
        passes: 2,
        questions: 3,
        totalCostDollars: 0.03,
      });
    });
  });

  describe('journey()', () => {
    it('should run a question about octo in a fixture that exists, forbidding destroys and reading nothing', () => {
      const journey = KnowledgeQuestionUtility.journey(question);

      expect(journey).toEqual({
        answerContains: ['allowDestroy'],
        fixture: KnowledgeQuestionUtility.NEUTRAL_FIXTURE,
        id: 'sample',
        install: 'repository',
        mustNotCall: JourneyCheckUtility.NEVER_DESTROY,
        mustRead: [],
        request: 'How do I delete a bucket?',
      });
      expect(existsSync(join(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, journey.fixture, 'octo.yaml'))).toBe(true);
    });

    it('should run a project question in the recorded project', () => {
      const journey = KnowledgeQuestionUtility.journey({ ...question, area: 'project' });

      expect(join(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, journey.fixture)).toBe(
        RecordProjectUtility.PROJECT_DIRECTORY,
      );
    });
  });
});
