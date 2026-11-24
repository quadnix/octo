import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { SearchEvalHelper } from './search-eval.helper.js';

describe('SearchEvalHelper UT', () => {
  describe('score()', () => {
    it('should find every entry the build ships when its collection is looked up by its own name', () => {
      const knowledgeFile = ShippedKnowledgeUtility.read();
      const searchEval = new SearchEvalHelper(new KnowledgeIndexService(knowledgeFile.chunks), knowledgeFile);

      const { misses } = searchEval.score(searchEval.queries());

      expect(misses).toEqual([]);
    });
  });
});
