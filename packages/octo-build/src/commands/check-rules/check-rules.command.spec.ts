import { jest } from '@jest/globals';
import { StateManagementService, TestContainer } from '@quadnix/octo';

const mockedReportError = jest.fn<(error: unknown) => void>();
const mockedCheckRules = jest.fn<(app: unknown) => Promise<unknown[]>>();
const mockedBootOcto = jest.fn<() => Promise<unknown>>();
const mockedBootStateProvider = jest.fn<() => Promise<void>>().mockResolvedValue();
const mockedRegisterRules = jest.fn<(octo: unknown, options: { required: boolean }) => boolean>();

jest.unstable_mockModule('../../utilities/octo/octo.utility.js', () => ({
  OctoUtility: {
    bootOcto: mockedBootOcto,
    bootStateProvider: mockedBootStateProvider,
    registerRules: mockedRegisterRules,
    reportError: mockedReportError,
    runCommand: async (_command: string, body: () => Promise<void>): Promise<void> => {
      try {
        await body();
      } catch (error) {
        mockedReportError(error);
        process.exit(1);
      }
    },
  },
}));

const { checkRulesCommand } = await import('./check-rules.command.js');

describe('checkRulesCommand UT', () => {
  const result = {
    name: 'team-tag',
    reason: 'Every bill names a team.',
    selected: 1,
    staleExceptions: [],
    subject: 'node',
    unmatchedExceptions: [],
    violations: [],
  };

  let consoleLogSpy: jest.SpiedFunction<typeof console.log>;
  let processExitSpy: jest.SpiedFunction<typeof process.exit>;

  beforeEach(async () => {
    await TestContainer.create({
      mocks: [
        {
          type: StateManagementService,
          value: {
            refreshState: jest.fn<() => Promise<void>>().mockResolvedValue(),
          } as unknown as StateManagementService,
        },
      ],
    });

    mockedCheckRules.mockResolvedValue([result]);
    mockedBootOcto.mockResolvedValue({ app: { name: 'test-app' }, octo: { checkRules: mockedCheckRules } });

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    mockedCheckRules.mockReset();
    mockedBootOcto.mockReset();
    mockedRegisterRules.mockReset();
    mockedReportError.mockReset();
  });

  afterAll(async () => {
    await TestContainer.reset();
  });

  it('should report the error and exit non-zero when no rules file is found', async () => {
    mockedRegisterRules.mockImplementation(() => {
      throw new Error('Rules file not found!');
    });

    await checkRulesCommand.handler();

    expect(mockedCheckRules).not.toHaveBeenCalled();
    expect(mockedReportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Rules file not found!' }));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should report the error and exit non-zero when a rule cannot be evaluated', async () => {
    mockedCheckRules.mockRejectedValue(
      new Error('Rule "cache-engine-7" assert cannot be evaluated on "@octo/cache=cache-1"!'),
    );

    await checkRulesCommand.handler();

    expect(consoleLogSpy).not.toHaveBeenCalled();
    expect(mockedReportError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Rule "cache-engine-7" assert cannot be evaluated on "@octo/cache=cache-1"!',
      }),
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should print what each rule found as JSON, requiring the rules file', async () => {
    await checkRulesCommand.handler();

    expect(mockedRegisterRules).toHaveBeenCalledWith({ checkRules: mockedCheckRules }, { required: true });
    expect(consoleLogSpy).toHaveBeenCalledWith(JSON.stringify([result], undefined, 2));
    expect(processExitSpy).not.toHaveBeenCalled();
  });
});
