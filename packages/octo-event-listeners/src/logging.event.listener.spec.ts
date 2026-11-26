import { jest } from '@jest/globals';
import {
  CommitModeCompletedEvent,
  Container,
  DiffAction,
  type DiffMetadata,
  ModeFinishedEvent,
  ModeStartedEvent,
  ModelTransactionTransactionEvent,
  RulesEvaluatedEvent,
  RunActionModeCompletedEvent,
  TerraformCommandFinishedEvent,
  TerraformProcessExitedEvent,
  TerraformProcessOutputEvent,
  TerraformProcessStartedEvent,
  ValidateModeCompletedEvent,
} from '@quadnix/octo';
import { Logger } from './logger/logger.factory.js';
import { LoggingEventListener, type LoggingEventListenerFactory } from './logging.event.listener.js';

/**
 * `EventService` is octo-internal, so it is resolved from the container by name.
 */
interface TestEventService {
  emit(event: unknown): void;
  emitAndWait(event: unknown): Promise<void>;
}

const modelDiff = (): DiffMetadata =>
  ({
    action: DiffAction.ADD,
    diff: {},
    field: 'serviceId',
    node: { getContext: () => 'service=my-site,app=test-app' },
    outputs: { 0: { getContext: () => '@octo/s3-website=bucket-site' } },
  }) as unknown as DiffMetadata;

const validateReport = (): ValidateModeCompletedEvent['payload']['report'] => ({
  attributedChanges: [],
  confidence: 'approximate',
  dataLoss: [],
  drift: [],
  failures: [],
  intentChanges: [
    {
      moduleId: 'website-module',
      octoAction: DiffAction.ADD,
      resourceContext: '@octo/s3-website=bucket-site',
      resourceId: 'bucket-site',
      terraformChanges: [{ address: 'aws_s3_bucket.site', changedFields: [], tfActions: ['create'] }],
    },
  ],
  moves: [],
  notes: [],
  uncertain: [],
});

/**
 * Covers the report the logger prints. The narrative lines around it go through `withMetadata()`,
 * which returns a child logger; the report is logged on the logger itself, so spying there captures
 * the report and nothing else.
 */
describe('LoggingEventListener UT', () => {
  let eventService: TestEventService;
  let infoSpy: jest.SpiedFunction<(message: string) => unknown>;

  beforeEach(async () => {
    const container = Container.getInstance();
    await container.get<LoggingEventListener, typeof LoggingEventListenerFactory>(LoggingEventListener, {
      args: [{ colorize: false, level: 'info' }],
    });
    eventService = (await container.get('EventService')) as TestEventService;

    infoSpy = jest.spyOn(Logger.shared().log, 'info').mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const printed = (): string => infoSpy.mock.calls.map(([message]) => String(message)).join('\n');

  const runValidate = async (): Promise<void> => {
    eventService.emit(new ModeStartedEvent('validate', { appName: 'test-app', mode: 'validate' }));
    eventService.emit(new ModelTransactionTransactionEvent(undefined as never, [[modelDiff()]]));
    eventService.emit(new ValidateModeCompletedEvent(undefined, { report: validateReport() }));
    await eventService.emitAndWait(
      new ModeFinishedEvent('validate', { appName: 'test-app', durationInMs: 1200, mode: 'validate' }),
    );
  };

  it('should print the report when the mode finishes', async () => {
    await runValidate();

    expect(printed()).toContain('test-app — octo validate');
    expect(printed()).toContain('WHAT WILL CHANGE');
    // The intent layer: named after what was edited, not after the module that rendered it.
    expect(printed()).toContain('added service=my-site');
  });

  it('should count terraform time that ran before the mode started', async () => {
    eventService.emit(
      new TerraformCommandFinishedEvent('plan', { command: 'plan', dir: '/tmp/a', durationInMs: 36_100, exitCode: 0 }),
    );
    await runValidate();

    expect(printed()).toContain('36.1s terraform');
  });

  it('should print no report for a mode that produces none', async () => {
    eventService.emit(new ModeStartedEvent('generate', { appName: 'test-app', mode: 'generate' }));
    await eventService.emitAndWait(
      new ModeFinishedEvent('generate', { appName: 'test-app', durationInMs: 12, mode: 'generate' }),
    );

    expect(printed()).not.toContain('WHAT WILL CHANGE');
  });

  it('should report a commit from the same events', async () => {
    eventService.emit(new ModeStartedEvent('commit', { appName: 'test-app', mode: 'commit' }));
    eventService.emit(
      new CommitModeCompletedEvent(undefined, {
        emptiedModuleIds: ['old-website-module'],
        resources: [],
        responses: [],
        warnings: [],
      } as never),
    );
    await eventService.emitAndWait(
      new ModeFinishedEvent('commit', { appName: 'test-app', durationInMs: 900, mode: 'commit' }),
    );

    expect(printed()).toContain('MODULES THAT NO LONGER RENDER ANYTHING');
    expect(printed()).toContain('old-website-module');
  });

  describe('rules', () => {
    let lines: string[];

    beforeEach(() => {
      lines = [];
      const log =
        (level: string) =>
        (message: string): number =>
          lines.push(`${level}: ${message}`);
      jest
        .spyOn(Logger.shared().log, 'withMetadata')
        .mockImplementation(() => ({ error: log('error'), info: log('info'), warn: log('warn') }) as never);
    });

    it('should name each node a rule does not hold for, and each stale and unmatched exception', async () => {
      await eventService.emitAndWait(
        new RulesEvaluatedEvent(undefined, {
          results: [
            {
              name: 'databases-in-private-subnets',
              reason: 'Databases are reached only from inside the VPC.',
              selected: 2,
              staleExceptions: [{ node: 'service=orders-db', reason: 'Orders was public once.' }],
              subject: 'node',
              unmatchedExceptions: [{ node: 'service=billing-bd', reason: 'Moves in Q3.' }],
              violations: [{ moduleId: 'billing-db-module', node: 'service=billing-db' }],
            },
          ],
        }),
      );

      expect(lines).toEqual([
        'error: Rule "databases-in-private-subnets" does not hold for 1 node(s): Databases are reached only from inside the VPC.',
        'error:   "service=billing-db" of module "billing-db-module"',
        'warn: Rule "databases-in-private-subnets" holds for its exception "service=orders-db"; remove it.',
        'warn: Rule "databases-in-private-subnets" excepts "service=billing-bd", which it does not select; correct or remove it.',
      ]);
    });

    it('should name a module a module rule does not hold for, by its module id alone', async () => {
      await eventService.emitAndWait(
        new RulesEvaluatedEvent(undefined, {
          results: [
            {
              name: 'module-ids-end-in-module',
              reason: 'Module ids are recognizable.',
              selected: 3,
              staleExceptions: [],
              subject: 'module',
              unmatchedExceptions: [],
              violations: [{ moduleId: 'billing-db', node: 'billing-db' }],
            },
            {
              name: 'buckets-block-public-access',
              reason: '',
              selected: 2,
              staleExceptions: [],
              subject: 'module',
              unmatchedExceptions: [],
              violations: [],
            },
          ],
        }),
      );

      expect(lines).toEqual([
        'error: Rule "module-ids-end-in-module" does not hold for 1 module(s): Module ids are recognizable.',
        'error:   module "billing-db"',
        'info: Rule "buckets-block-public-access" holds for 2 module(s).',
      ]);
    });

    it('should say a rule selecting nothing selects nothing, and a rule holding holds', async () => {
      await eventService.emitAndWait(
        new RulesEvaluatedEvent(undefined, {
          results: [
            {
              name: 'gateways',
              reason: '',
              selected: 0,
              staleExceptions: [],
              subject: 'node',
              unmatchedExceptions: [],
              violations: [],
            },
            {
              name: 'team-tag',
              reason: '',
              selected: 3,
              staleExceptions: [],
              subject: 'node',
              unmatchedExceptions: [],
              violations: [{ exception: 'sg', moduleId: 'sg-module', node: 'sg' }],
            },
          ],
        }),
      );

      expect(lines).toEqual([
        'warn: Rule "gateways" selects nothing.',
        'info: Rule "team-tag" holds for 2 node(s), and lets 1 through by exception.',
      ]);
    });
  });

  describe('run-action', () => {
    let lines: string[];

    beforeEach(() => {
      lines = [];
      jest
        .spyOn(Logger.shared().log, 'withMetadata')
        .mockImplementation(() => ({ info: (message: string) => lines.push(message) }) as never);
    });

    it('should say why a run-action that ran nothing ran nothing', async () => {
      await eventService.emitAndWait(
        new RunActionModeCompletedEvent(undefined, {
          action: 'noop',
          predecessorResourceId: 'image-old',
          reason: 'taken-from-predecessor',
          resourceId: 'image-new',
        }),
      );

      expect(lines).toEqual([
        'Run-action "image-new": nothing to do, took the response of "image-old", which it renames.',
      ]);
    });

    it('should say what a run-action that ran did', async () => {
      await eventService.emitAndWait(
        new RunActionModeCompletedEvent(undefined, { action: 'add', resourceId: 'image-new' }),
      );

      expect(lines).toEqual(['Run-action "image-new": added.']);
    });
  });

  describe('terraform output', () => {
    let lines: [string, Record<string, unknown>, string][];

    beforeEach(() => {
      lines = [];
      const record =
        (level: string, metadata: Record<string, unknown>) =>
        (message: string): void => {
          lines.push([level, metadata, message]);
        };
      jest.spyOn(Logger.shared().log, 'withMetadata').mockImplementation(
        (metadata) =>
          ({
            debug: record('debug', metadata as Record<string, unknown>),
            info: record('info', metadata as Record<string, unknown>),
          }) as never,
      );
    });

    const startProcess = (processId: number, args: string[]): void => {
      eventService.emit(
        new TerraformProcessStartedEvent(args[0], { args, binary: 'terragrunt', dir: '/tf', processId }),
      );
    };

    it('should print each whole line a process wrote, tagged with its process and stream', async () => {
      startProcess(1, ['apply']);
      eventService.emit(new TerraformProcessOutputEvent('apply', { processId: 1, stream: 'stdout', text: 'Creat' }));
      eventService.emit(
        new TerraformProcessOutputEvent('apply', { processId: 1, stream: 'stdout', text: 'ing...\nDone' }),
      );
      eventService.emit(new TerraformProcessOutputEvent('apply', { processId: 1, stream: 'stderr', text: 'warn\n' }));
      await eventService.emitAndWait(new TerraformProcessExitedEvent('apply', { exitCode: 0, processId: 1 }));

      expect(lines.filter(([level]) => level === 'info')).toEqual([
        ['info', { command: 'apply', processId: 1, stream: 'stdout' }, 'Creating...'],
        ['info', { command: 'apply', processId: 1, stream: 'stderr' }, 'warn'],
        ['info', { command: 'apply', processId: 1, stream: 'stdout' }, 'Done'],
      ]);
    });

    it('should ignore the JSON a process asked for JSON wrote, and print its stderr', async () => {
      startProcess(2, ['show', '-json', 'plan']);
      eventService.emit(new TerraformProcessOutputEvent('show', { processId: 2, stream: 'stdout', text: '{"a":' }));
      eventService.emit(new TerraformProcessOutputEvent('show', { processId: 2, stream: 'stderr', text: 'warn\n' }));
      await eventService.emitAndWait(new TerraformProcessExitedEvent('show', { exitCode: 0, processId: 2 }));

      expect(lines.filter(([, metadata]) => 'stream' in metadata)).toEqual([
        ['info', { command: 'show', processId: 2, stream: 'stderr' }, 'warn'],
      ]);
    });
  });
});
