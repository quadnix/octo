import { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { KnowledgeEvalHelper, type KnowledgeEvalRequest } from './knowledge-eval.helper.js';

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
 * One request, answered at `answers`.
 */
const requestsOf = (answers: string[][]): KnowledgeEvalRequest[] => [
  { answers, id: 'hooks', request: 'run code before apply', reworded: 'call my script ahead of a deploy' },
];

describe('KnowledgeEvalHelper UT', () => {
  describe('check()', () => {
    it('should refuse an answer that holds no entry, a repeated id, and a collection no request is answered in', async () => {
      const knowledgeEval = new KnowledgeEvalHelper(new KnowledgeIndexService(CHUNKS));
      const requests = requestsOf([['/docs/techniques/hooks'], ['/docs/techniques/missing']]);
      requests.push(requests[0]);

      const problems = await knowledgeEval.check(requests);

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
    it('should list a wording no transcript holds as not asked, in the rewording when a request has one', async () => {
      const knowledgeEval = new KnowledgeEvalHelper(new KnowledgeIndexService(CHUNKS));
      const requests: KnowledgeEvalRequest[] = [
        ...requestsOf([['/docs/techniques/hooks']]),
        { answers: [['/sdk/octo/class/AppLockError']], id: 'lock', request: 'app lock held' },
      ];

      const score = await knowledgeEval.score(requests, []);

      expect(score).toEqual({
        collections: { docs: {}, project: {} },
        met: 0,
        notAsked: ['hooks~reworded', 'lock'],
        requests: 0,
        results: [],
      });
    });

    it('should meet a wording that read an address of every answer group, and list the reads answering nothing', async () => {
      const knowledgeEval = new KnowledgeEvalHelper(new KnowledgeIndexService(CHUNKS));
      const requests: KnowledgeEvalRequest[] = [
        ...requestsOf([['/docs/techniques/hooks'], ['/sdk/octo/class/AppLockError']]),
        { answers: [['/docs/techniques/hooks']], id: 'deploy', request: 'hooks around apply' },
      ];

      const score = await knowledgeEval.score(requests, [
        {
          calls: [{ address: '/docs/techniques/hooks', read: '/docs/techniques/hooks', tool: 'read' }],
          costDollars: 0.1,
          finished: true,
          id: 'hooks',
          request: 'run code before apply',
        },
        {
          calls: [
            { collection: 'Guides', found: ['/docs/techniques/hooks'], tool: 'search', words: 'hooks' },
            { address: 'map', read: 'map', tool: 'read' },
            { address: '/docs/techniques/hooks#on-commit', read: '/docs/techniques/hooks', tool: 'read' },
            { address: '/sdk/octo/class/AppLockError', read: '/sdk/octo/class/AppLockError', tool: 'read' },
          ],
          costDollars: 0.1,
          finished: true,
          id: 'hooks~reworded',
          request: 'call my script ahead of a deploy',
        },
        {
          calls: [
            { address: '/docs/missing', tool: 'read' },
            { address: '/sdk/octo/class/Octo', read: '/sdk/octo/class/Octo', tool: 'read' },
          ],
          costDollars: 0.1,
          finished: true,
          id: 'deploy',
          request: 'hooks around apply',
        },
      ]);

      expect(score).toEqual({
        collections: { docs: { Errors: { met: 1, requests: 1 }, Guides: { met: 0.5, requests: 2 } }, project: {} },
        met: 0.5,
        notAsked: [],
        requests: 2,
        results: [
          {
            extraReads: [],
            id: 'hooks~reworded',
            met: true,
            reads: ['/docs/techniques/hooks', '/sdk/octo/class/AppLockError'],
            searches: [{ collection: 'Guides', words: 'hooks' }],
          },
          {
            extraReads: ['/sdk/octo/class/Octo'],
            id: 'deploy',
            met: false,
            reads: ['/sdk/octo/class/Octo'],
            searches: [],
          },
        ],
      });
    });
  });
});
