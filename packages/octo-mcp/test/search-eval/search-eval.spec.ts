import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { SearchEval } from './search-eval.js';

describe('SearchEval UT', () => {
  describe('score()', () => {
    it('should find every entry the build ships when its collection is looked up by its own name', () => {
      const knowledgeFile = ShippedKnowledgeUtility.read();
      const searchEval = new SearchEval(new KnowledgeIndexService(knowledgeFile.chunks), knowledgeFile);

      const { misses } = searchEval.score(searchEval.queries());

      expect(misses).toEqual([]);
    });
  });
});
