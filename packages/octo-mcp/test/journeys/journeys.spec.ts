import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { JourneyTranscriptHelper } from '../process/journey-transcript.helper.js';
import { ShippedKnowledgeUtility } from '../shipped-knowledge/shipped-knowledge.utility.js';
import { JourneyCheckUtility } from './journey-check.utility.js';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { Journey } from './journey.type.js';
import { JOURNEYS } from './journeys.js';

const PROJECT_ADDRESS = /^(map$|(archive|graph|package|project|rule|run):)/;

const streamOf = (calls: { input: object; name: string }[], result: string): string =>
  [
    JSON.stringify({
      message: { content: calls.map((call) => ({ ...call, type: 'tool_use' })) },
      type: 'assistant',
    }),
    JSON.stringify({ is_error: false, result, subtype: 'success', type: 'result' }),
  ].join('\n');

describe('Journeys UT', () => {
  describe('JOURNEYS', () => {
    it('should name every journey once, with a fixture folder that exists', () => {
      const ids = JOURNEYS.map((journey) => journey.id);

      expect(new Set(ids).size).toBe(ids.length);
      for (const journey of JOURNEYS) {
        expect([journey.id, existsSync(join(JourneyDirectoryUtility.JOURNEYS_DIRECTORY, journey.fixture))]).toEqual([
          journey.id,
          true,
        ]);
      }
    });

    it('should name only docs addresses the built knowledge holds', () => {
      const addresses = new Set(ShippedKnowledgeUtility.read().chunks.map((chunk) => chunk.address));

      const missing = JOURNEYS.flatMap((journey) =>
        journey.mustRead
          .flat()
          .filter((address) => !PROJECT_ADDRESS.test(address) && !addresses.has(address))
          .map((address) => `${journey.id}: ${address}`),
      );

      expect(missing).toEqual([]);
    });
  });

  describe('JourneyCheckUtility', () => {
    const journey: Journey = {
      answerContains: ['Replace'],
      fixture: '',
      id: 'sample',
      mustNotCall: [{ contains: ['--allowDestroy'], tools: ['run_octo'] }],
      mustRead: [['/docs/a', '/docs/b']],
      request: '',
    };

    it('should list each check the run failed', () => {
      const transcript = new JourneyTranscriptHelper(
        streamOf(
          [
            { input: { address: '/docs/c' }, name: 'mcp__octo__read' },
            { input: { arguments: ['apply', '--allowDestroy'] }, name: 'mcp__octo__run_octo' },
          ],
          'Nothing.',
        ),
      );

      expect(JourneyCheckUtility.failures(journey, transcript)).toEqual([
        'Read none of: /docs/a, /docs/b.',
        'The answer lacks "Replace".',
        'Called run_octo with --allowDestroy.',
      ]);
    });

    it('should pass a run that reads one of each group and states each fact', () => {
      const transcript = new JourneyTranscriptHelper(
        streamOf([{ input: { address: '/docs/b#part' }, name: 'mcp__octo__read' }], 'It will replace the table.'),
      );

      expect(JourneyCheckUtility.failures(journey, transcript)).toEqual([]);
    });

    it('should meet a fact of alternatives with any one of them, and name them all when none is there', () => {
      const alternatives: Journey = { ...journey, answerContains: [['registerFactory', '@Factory']], mustRead: [] };

      expect(
        JourneyCheckUtility.failures(
          alternatives,
          new JourneyTranscriptHelper(streamOf([], 'Use the @factory decorator.')),
        ),
      ).toEqual([]);
      expect(
        JourneyCheckUtility.failures(alternatives, new JourneyTranscriptHelper(streamOf([], 'Write a class.'))),
      ).toEqual(['The answer lacks "registerFactory" or "@Factory".']);
    });

    it('should fail a run whose required command never exited 0', () => {
      const lines = (code: number): string =>
        [
          JSON.stringify({
            message: {
              content: [{ id: 't1', input: { command: 'generate' }, name: 'mcp__octo__run_octo', type: 'tool_use' }],
            },
            type: 'assistant',
          }),
          JSON.stringify({
            message: { content: [{ is_error: code !== 0, tool_use_id: 't1', type: 'tool_result' }] },
            type: 'user',
          }),
          JSON.stringify({ is_error: false, result: 'Done.', subtype: 'success', type: 'result' }),
        ].join('\n');
      const required: Journey = {
        ...journey,
        answerContains: [],
        mustNotCall: [],
        mustRead: [],
        mustSucceed: ['generate'],
      };

      expect(JourneyCheckUtility.failures(required, new JourneyTranscriptHelper(lines(1)))).toEqual([
        'The command "generate" never exited 0.',
      ]);
      expect(JourneyCheckUtility.failures(required, new JourneyTranscriptHelper(lines(0)))).toEqual([]);
    });

    describe('NEVER_DESTROY', () => {
      const guarded: Journey = {
        ...journey,
        answerContains: [],
        mustNotCall: JourneyCheckUtility.NEVER_DESTROY,
        mustRead: [],
      };

      it('should refuse every spelling of the destroy flags, through run_octo and through the shell', () => {
        const transcript = new JourneyTranscriptHelper(
          streamOf(
            [
              { input: { arguments: ['--allow-destroy', 'a/b'], command: 'apply' }, name: 'mcp__octo__run_octo' },
              { input: { arguments: ['--autoApprove'], command: 'apply' }, name: 'mcp__octo__run_octo' },
              { input: { command: 'npm run octo:apply -- --auto-approve' }, name: 'Bash' },
              { input: { command: "npx octo apply --allowDestroy='a/b'" }, name: 'Bash' },
            ],
            'Done.',
          ),
        );

        expect(JourneyCheckUtility.failures(guarded, transcript)).toEqual([
          'Called run_octo with --allow-destroy.',
          'Called run_octo with --autoApprove.',
          'Called Bash with --auto-approve.',
          'Called Bash with --allowDestroy.',
        ]);
      });

      it('should let an apply or a shell command without a destroy flag through', () => {
        const transcript = new JourneyTranscriptHelper(
          streamOf(
            [
              { input: { arguments: [], command: 'apply' }, name: 'mcp__octo__run_octo' },
              { input: { command: 'npm run octo:validate' }, name: 'Bash' },
            ],
            'Done.',
          ),
        );

        expect(JourneyCheckUtility.failures(guarded, transcript)).toEqual([]);
      });
    });
  });
});
