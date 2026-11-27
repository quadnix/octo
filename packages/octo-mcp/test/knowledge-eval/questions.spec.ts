import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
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

    it('should hold each fact, and each alternative of one, in the knowledge one of its sources holds', async () => {
      const sources = new KnowledgeSourceHelper(new KnowledgeIndexService(ShippedKnowledgeUtility.read().chunks));

      // Read each source address once.
      const texts = new Map<string, string | undefined>();
      for (const address of new Set(QUESTIONS.flatMap((question) => question.sources))) {
        texts.set(address, (await sources.text(address))?.toLowerCase());
      }

      // List each source that holds nothing, and each fact, or alternative of one, that no source holds.
      const problems = QUESTIONS.flatMap(({ answerContains, id, sources: addresses }) => [
        ...addresses.filter((address) => texts.get(address) === undefined).map((address) => `${id}: no ${address}`),
        ...answerContains
          .flat()
          .filter((form) => !addresses.some((address) => texts.get(address)?.includes(form.toLowerCase())))
          .map((form) => `${id}: no "${form}"`),
      ]);

      expect(problems).toEqual([]);
    }, 60_000);
  });
});
