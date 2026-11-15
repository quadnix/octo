import { resolve } from 'path';
import { jest } from '@jest/globals';
import { Container, type Octo, TerraformUtility, TestContainer } from '@quadnix/octo';
import type { ArgumentsCamelCase } from 'yargs';

/**
 * Derived from the method that produces it: octo does not export its modes, and the report has no
 * meaning apart from being what `validate` returns.
 */
type ValidateReport = Awaited<ReturnType<Octo['validate']>>;

type TerraformPlanResult = {
  errors: Map<string, string>;
  plans: Parameters<TerraformUtility['findPlannedDestroys']>[0];
};

const emptyReport = (): ValidateReport => ({
  attributedChanges: [],
  confidence: 'exact',
  dataLoss: [],
  drift: [],
  failures: [],
  intentChanges: [],
  moves: [],
  notes: [],
  uncertain: [],
});

const mockedBootOcto = jest.fn<
  () => Promise<{
    app: unknown;
    octo: {
      assertCredentials: jest.Mock<(minimumRemainingInMs: number) => Promise<void>>;
      validate: jest.Mock<(...args: unknown[]) => Promise<ValidateReport>>;
    };
  }>
>();
const mockedPrepareCallbackEnvironment = jest.fn<() => void>();
const mockedReportError = jest.fn<(error: unknown) => void>();

// Real ESM (`--experimental-vm-modules`) doesn't support `jest.mock()`'s hoisted auto-mocking of
// named function exports the way Jest's CJS mode does — `jest.unstable_mockModule` + a dynamic
// `import()` of the module under test (below) is the mechanism that actually works here.
jest.unstable_mockModule('../../utilities/octo/octo.utility.js', () => ({
  OctoUtility: {
    bootOcto: mockedBootOcto,
    prepareCallbackEnvironment: mockedPrepareCallbackEnvironment,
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

const { validateCommand } = await import('./validate.command.js');

describe('validateCommand UT', () => {
  const terragruntDir = 'my-terragrunt-dir';
  const resolvedDir = resolve(process.cwd(), terragruntDir);
  const argv = { _: [], $0: 'octo', terragruntDir } as unknown as ArgumentsCamelCase<{ terragruntDir: string }>;

  let assertCredentialsMock: jest.Mock<(minimumRemainingInMs: number) => Promise<void>>;
  let octoValidateMock: jest.Mock<(...args: unknown[]) => Promise<ValidateReport>>;
  let terraformUtilityMock: { plan: jest.Mock<() => Promise<TerraformPlanResult>> };
  let processExitSpy: jest.SpiedFunction<typeof process.exit>;
  let consoleErrorSpy: jest.SpiedFunction<typeof console.error>;
  let consoleLogSpy: jest.SpiedFunction<typeof console.log>;

  beforeEach(async () => {
    octoValidateMock = jest.fn<(...args: unknown[]) => Promise<ValidateReport>>().mockResolvedValue(emptyReport());
    assertCredentialsMock = jest.fn<(minimumRemainingInMs: number) => Promise<void>>().mockResolvedValue(undefined);
    mockedBootOcto.mockResolvedValue({
      app: {},
      octo: { assertCredentials: assertCredentialsMock, validate: octoValidateMock },
    });

    terraformUtilityMock = {
      plan: jest.fn<() => Promise<TerraformPlanResult>>().mockResolvedValue({ errors: new Map(), plans: new Map() }),
    };
    await TestContainer.create({
      mocks: [{ type: TerraformUtility, value: terraformUtilityMock as unknown as TerraformUtility }],
    });

    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await TestContainer.reset();
  });

  it("refuses to validate when an account's credentials end within five minutes", async () => {
    assertCredentialsMock.mockRejectedValue(new Error('Account "123456789012" credentials have ended!'));

    await validateCommand.handler(argv);

    expect(assertCredentialsMock).toHaveBeenCalledWith(5 * 60_000);
    expect(terraformUtilityMock.plan).not.toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should hand the whole plan result to octo.validate() and print its verdict', async () => {
    // The `errors` half matters as much as the `plans` half: validate can only say why a folder could
    // not be inspected if it is given terraform's message.
    const planResult: TerraformPlanResult = {
      errors: new Map(),
      plans: new Map([['module-a', { resource_changes: [] }]]),
    };
    terraformUtilityMock.plan.mockResolvedValue(planResult);

    await validateCommand.handler(argv);

    expect(terraformUtilityMock.plan).toHaveBeenCalledWith(resolvedDir, { json: true });
    expect(octoValidateMock).toHaveBeenCalledWith({}, planResult);
    expect(consoleLogSpy).not.toHaveBeenCalled();
    expect(processExitSpy).not.toHaveBeenCalled();
  });

  // The report itself, verdict included, is rendered by the registered listeners. The handler writes
  // nothing to stdout at all, so that pino is its only writer and the output cannot come out
  // interleaved.
  it('should leave rendering the report to the listeners', async () => {
    await validateCommand.handler(argv);

    expect(consoleLogSpy).not.toHaveBeenCalled();
  });

  it('should report drift without failing — drift is a finding to act on, not a broken run', async () => {
    octoValidateMock.mockResolvedValue({
      ...emptyReport(),
      drift: [{ address: 'aws_nat_gateway.nat-1', moduleId: 'module-a', tfActions: ['create'] }],
    });

    await validateCommand.handler(argv);

    expect(processExitSpy).not.toHaveBeenCalled();
  });

  it('should exit non-zero only when a folder could not be inspected', async () => {
    octoValidateMock.mockResolvedValue({
      ...emptyReport(),
      failures: [{ message: 'Terraform failed to plan module "module-a":\nError: boom', moduleId: 'module-a' }],
    });

    await validateCommand.handler(argv);

    expect(mockedReportError).toHaveBeenCalledWith(new Error('Validation could not complete!'));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should report and exit on a thrown error', async () => {
    mockedBootOcto.mockRejectedValue(new Error('boom'));

    await validateCommand.handler(argv);

    expect(mockedReportError).toHaveBeenCalled();
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should forward --terraformBinary/--terragruntBinary/--timeoutInMs overrides to the container', async () => {
    // TestContainer's mock (above) uses registerValue, which ignores any `args` passed to
    // container.get() — this test bypasses it with a direct spy to assert what the command
    // actually forwards.
    const getSpy = jest.spyOn(Container.getInstance(), 'get').mockResolvedValue(terraformUtilityMock);

    const overriddenArgv = {
      ...argv,
      terraformBinary: '/opt/bin/terraform',
      terragruntBinary: '/opt/bin/terragrunt',
      timeoutInMs: 1000,
    };
    await validateCommand.handler(overriddenArgv);

    expect(getSpy).toHaveBeenCalledWith(TerraformUtility, {
      args: [
        { terraformBinary: '/opt/bin/terraform', terragruntBinary: '/opt/bin/terragrunt', timeoutInMs: 1000 },
        true,
      ],
    });
  });

  it('should forward undefined overrides when no CLI flags are given, still with forceNew: true', async () => {
    const getSpy = jest.spyOn(Container.getInstance(), 'get').mockResolvedValue(terraformUtilityMock);

    await validateCommand.handler(argv);

    expect(getSpy).toHaveBeenCalledWith(TerraformUtility, {
      args: [{ terraformBinary: undefined, terragruntBinary: undefined, timeoutInMs: undefined }, true],
    });
  });
});
