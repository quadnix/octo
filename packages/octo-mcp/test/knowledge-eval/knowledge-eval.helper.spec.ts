import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { KnowledgeEvalHelper, type KnowledgeEvalRequestSet } from './knowledge-eval.helper.js';

const CHUNKS: KnowledgeChunk[] = [
  {
    address: '/docs/techniques/hooks',
    collection: 'Guides',
    content: 'Hooks.',
    division: 'Techniques',
    names: [],
    summary: 'Run your own code before and after an action.',
    title: 'Hooks',
  },
  {
    address: '/sdk/octo/class/AppLockError',
    collection: 'Errors',
    content: 'AppLockError.',
    names: ['AppLockError'],
    summary: 'Thrown when the app lock is held.',
    title: 'AppLockError',
  },
];

/**
 * A set of one request per wording source, answered at `answers`.
 */
const requestSetOf = (answers: string[][]): KnowledgeEvalRequestSet => ({
  collections: [
    { answers, id: 'hooks', request: 'run code before apply', reworded: 'call my script ahead of a deploy' },
  ],
  guides: [],
  users: [],
});

describe('KnowledgeEvalHelper UT', () => {
  describe('check()', () => {
    it('should refuse an answer that holds no entry, a repeated id, and a collection no request is answered in', async () => {
      const knowledgeEval = new KnowledgeEvalHelper(new KnowledgeIndexService(CHUNKS));
      const requestSet = requestSetOf([['/docs/techniques/hooks'], ['/docs/techniques/missing']]);
      requestSet.users.push(requestSet.collections[0]);

      const problems = await knowledgeEval.check(requestSet);

      expect(problems).toContain('Request "hooks" is in the set more than once!');
      expect(problems).toContain('Request "hooks" is answered at "/docs/techniques/missing", which holds no entry!');
      expect(problems).toContain('No request is answered in the docs collection "Errors"!');
      expect(problems).toContain('No request is answered in the project collection "Runs"!');
      expect(problems).not.toContain('No request is answered in the docs collection "Guides"!');
    });

    it('should accept requests.json, against the docs the build ships and the recorded project', async () => {
      const knowledgeEval = new KnowledgeEvalHelper(new KnowledgeIndexService(ShippedKnowledgeUtility.read().chunks));

      expect(await knowledgeEval.check(KnowledgeEvalHelper.readRequests())).toEqual([]);
    });
  });

  describe('score()', () => {
    it('should list a wording no transcript holds as not asked', async () => {
      const knowledgeEval = new KnowledgeEvalHelper(new KnowledgeIndexService(CHUNKS));

      const score = await knowledgeEval.score(requestSetOf([['/docs/techniques/hooks']]), []);

      expect(score).toEqual({
        collections: { docs: {}, project: {} },
        met: 0,
        notAsked: ['hooks', 'hooks~reworded'],
        requests: 0,
        results: [],
      });
    });

    it('should meet a wording that read an address of every answer group, and list the reads answering nothing', async () => {
      const knowledgeEval = new KnowledgeEvalHelper(new KnowledgeIndexService(CHUNKS));
      const requestSet = requestSetOf([['/docs/techniques/hooks'], ['/sdk/octo/class/AppLockError']]);

      const score = await knowledgeEval.score(requestSet, [
        {
          calls: [
            { collection: 'Guides', found: ['/docs/techniques/hooks'], tool: 'search', words: 'hooks' },
            { address: 'map', read: 'map', tool: 'read' },
            { address: '/docs/techniques/hooks#on-commit', read: '/docs/techniques/hooks', tool: 'read' },
            { address: '/sdk/octo/class/AppLockError', read: '/sdk/octo/class/AppLockError', tool: 'read' },
          ],
          costDollars: 0.1,
          finished: true,
          id: 'hooks',
          request: 'run code before apply',
        },
        {
          calls: [
            { address: '/docs/techniques/hooks', read: '/docs/techniques/hooks', tool: 'read' },
            { address: '/docs/missing', tool: 'read' },
            { address: '/sdk/octo/class/Octo', read: '/sdk/octo/class/Octo', tool: 'read' },
          ],
          costDollars: 0.1,
          finished: true,
          id: 'hooks~reworded',
          request: 'call my script ahead of a deploy',
        },
      ]);

      expect(score).toEqual({
        collections: { docs: { Errors: { met: 0.5, requests: 2 }, Guides: { met: 0.5, requests: 2 } }, project: {} },
        met: 0.5,
        notAsked: [],
        requests: 2,
        results: [
          {
            extraReads: [],
            id: 'hooks',
            met: true,
            reads: ['/docs/techniques/hooks', '/sdk/octo/class/AppLockError'],
            searches: [{ collection: 'Guides', words: 'hooks' }],
          },
          {
            extraReads: ['/sdk/octo/class/Octo'],
            id: 'hooks~reworded',
            met: false,
            reads: ['/docs/techniques/hooks', '/sdk/octo/class/Octo'],
            searches: [],
          },
        ],
      });
    });
  });
});
