import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jest } from '@jest/globals';
import {
  CommandFailedEvent,
  CommandFinishedEvent,
  CommandStartedEvent,
  Container,
  type Event,
  type Octo,
} from '@quadnix/octo';

import { OctoUtility } from './octo.utility.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('OctoUtility UT', () => {
  describe('registerRules()', () => {
    let directory: string;
    let octo: Octo;
    let registerRules: jest.Mock<Octo['registerRules']>;

    beforeEach(async () => {
      directory = await mkdtemp(join(tmpdir(), 'octo-rules-'));
      await copyFile(
        join(__dirname, '..', '..', '..', 'test', 'resources', 'terraform-minimal-definition.yml'),
        join(directory, 'octo.yaml'),
      );
      process.env.OCTO_DEFINITION_FILE_PATH = join(directory, 'octo.yaml');
      registerRules = jest.fn<Octo['registerRules']>();
      octo = { registerRules } as unknown as Octo;
    });

    afterEach(async () => {
      delete process.env.OCTO_DEFINITION_FILE_PATH;
      await rm(directory, { force: true, recursive: true });
    });

    it('should register nothing when there is no rules file', () => {
      expect(OctoUtility.registerRules(octo)).toBe(false);
      expect(registerRules).not.toHaveBeenCalled();
    });

    it('should register the rules of the rules file', async () => {
      await writeFile(
        join(directory, 'rules.yaml'),
        [
          'rules:',
          '  - name: team-tag',
          '    reason: Every bill names a team.',
          '    select: resources',
          '    assert: "\'team\' in self.tags"',
        ].join('\n'),
      );

      expect(OctoUtility.registerRules(octo)).toBe(true);
      expect(registerRules).toHaveBeenCalledWith([
        { assert: "'team' in self.tags", name: 'team-tag', reason: 'Every bill names a team.', select: 'resources' },
      ]);
    });
  });

  describe('runCommand()', () => {
    let emitted: Event<unknown>[];
    let processExitSpy: jest.SpiedFunction<typeof process.exit>;

    beforeEach(async () => {
      emitted = [];
      const eventService = (await Container.getInstance().get('EventService')) as {
        emit(event: Event<unknown>): void;
        emitAndWait(event: Event<unknown>): Promise<void>;
      };
      jest.spyOn(eventService, 'emit').mockImplementation((event) => {
        emitted.push(event);
      });
      jest.spyOn(eventService, 'emitAndWait').mockImplementation(async (event) => {
        emitted.push(event);
      });
      jest.spyOn(console, 'error').mockImplementation(() => {});
      processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should announce the failure with the error thrown, report it, and exit with 1 when the command throws', async () => {
      const error = new Error('App already locked!');
      await OctoUtility.runCommand('lock', async () => {
        throw error;
      });

      expect(emitted.map((e) => e.constructor)).toEqual([CommandStartedEvent, CommandFailedEvent]);
      expect(emitted[1].payload).toEqual({ command: 'lock', durationInMs: expect.any(Number), error });
      expect(console.error).toHaveBeenCalled();
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('should announce, record and print the next step it names for the error', async () => {
      const error = new Error('App already locked!');
      await OctoUtility.runCommand(
        'lock',
        async () => {
          throw error;
        },
        (thrown) => (thrown === error ? 'Run "octo lock --lockId lock-1".' : undefined),
      );

      expect(emitted[1].payload).toMatchObject({
        command: 'lock',
        error,
        nextStep: 'Run "octo lock --lockId lock-1".',
      });
      expect(console.error).toHaveBeenLastCalledWith(expect.stringContaining('Run "octo lock --lockId lock-1".'));
    });

    it('should announce the command and its end', async () => {
      await OctoUtility.runCommand('generate', async () => undefined);

      expect(emitted.map((e) => e.constructor)).toEqual([CommandStartedEvent, CommandFinishedEvent]);
      expect(emitted[0].payload).toEqual({ command: 'generate' });
      expect(processExitSpy).not.toHaveBeenCalled();
    });
  });
});
