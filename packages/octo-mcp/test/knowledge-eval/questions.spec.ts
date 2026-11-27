import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { KnowledgeQuestionUtility } from './knowledge-question.utility.js';
import { KnowledgeSourceHelper } from './knowledge-source.helper.js';
import { QUESTIONS } from './questions.js';

describe('Questions UT', () => {
  describe('QUESTIONS', () => {
    it('should name every question once, with one or two facts and a source', () => {
      const ids = QUESTIONS.map(({ id }) => id);

      expect(new Set(ids).size).toBe(ids.length);
      expect(
        QUESTIONS.filter(
          ({ answerContains, sources }) => answerContains.length < 1 || answerContains.length > 2 || sources.length < 1,
        ).map(({ id }) => id),
      ).toEqual([]);
    });

    it('should name a recorded source only in a question about the project', () => {
      expect(
        QUESTIONS.filter(
          ({ area, sources }) => area !== 'project' && sources.some((source) => typeof source !== 'string'),
        ).map(({ id }) => id),
      ).toEqual([]);
    });

    it('should hold each fact of a question about octo in the docs one of its sources holds', async () => {
      const sources = new KnowledgeSourceHelper(new KnowledgeIndexService(ShippedKnowledgeUtility.read().chunks));

      expect(
        await KnowledgeQuestionUtility.unanswerable(
          QUESTIONS.filter(({ area }) => area !== 'project'),
          sources,
        ),
      ).toEqual([]);
    }, 60_000);
  });
});
