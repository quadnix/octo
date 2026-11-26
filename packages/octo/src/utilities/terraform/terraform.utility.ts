import { spawn } from 'node:child_process';
import { type Dirent, existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Factory } from '../../decorators/factory.decorator.js';
import { TerraformCommandError, TerraformFormatError } from '../../errors/index.js';
import {
  TerraformCommandFinishedEvent,
  TerraformCommandStartedEvent,
  TerraformProcessExitedEvent,
  TerraformProcessOutputEvent,
  TerraformProcessStartedEvent,
} from '../../events/index.js';
import { Container } from '../../functions/container/container.js';
import type { TerraformOutputs } from '../../modes/commit.mode.js';
import type { TerraformPlan } from '../../modes/validate.mode.js';
import { EventService } from '../../services/event/event.service.js';
import { TerraformStateService } from '../../services/state-management/terraform-state.service.js';
import { PROJECT_ROOT_VARIABLE_NAME } from '../../services/terraform/terraform.type.js';

const DEFAULT_STATE_CHECK_IN_INTERVAL_IN_MS = 10 * 1000;
const DEFAULT_TIMEOUT_IN_MS = 60 * 60 * 1000; // 60 minutes.
const TERRAGRUNT_LOG_FORMAT =
  // eslint-disable-next-line spellcheck/spell-checker
  "%level(case=upper,width=6) %prefix(path=short-relative,prefix='[',suffix='] ')%tf-path(suffix=': ')%msg(path=relative)";
const TERRAFORM_STATE_FILE_NAME = 'terraform.tfstate';

/**
 * One unit of a terragrunt run report.
 */
type RunReportUnit = { Cause?: string; Name: string; Reason?: string; Result: string };

/**
 * A terragrunt run report's units, keyed by their folder name.
 */
type RunReport = Map<string, RunReportUnit>;

/**
 * The commands that change infrastructure, and so are left unbounded unless the caller asks for a
 * bound. Everything else only reads, where a timeout costs nothing and catches a hang.
 */
const MUTATING_COMMANDS = new Set(['apply', 'destroy']);

/**
 * The terraform plan actions that leave a resource in place. Any other action may destroy it.
 */
const NON_DESTROYING_PLAN_ACTIONS = new Set(['create', 'forget', 'no-op', 'read', 'update']);

/**
 * How much of a process's stderr {@link TerraformCommandError} carries. Everything it wrote goes out
 * as it is written, in {@link TerraformProcessOutputEvent}, and the error's message leaves it out.
 */
const STDERR_TAIL_LENGTH = 64 * 1024;

interface TerraformRawResult {
  readonly args: string[];
  readonly exitCode: number;
}

/**
 * The result of planning every module folder under a terragrunt directory.
 *
 * A folder appears in exactly one of the two maps: in `plans` when terraform produced a plan, or in
 * `errors` with the reason it could not. Both are keyed by the folder name, i.e. the octo `moduleId`.
 * `errors` is what lets `validate` say why a folder could not be inspected.
 */
interface TerraformPlanResult {
  errors: Map<string, string>;
  plans: Map<string, TerraformPlan>;
}

/**
 * Octo's single interface to the terraform and terragrunt binaries.
 *
 * {@link Octo.generate} writes module folders; this runs them, and turns their output back into the
 * shapes the other modes expect - `plan(dir, { json: true })` feeds {@link Octo.validate}, and
 * `output(dir, { json: true })` feeds {@link Octo.commit}. Routing every invocation through one class
 * is what keeps flags, timeouts, and event emission consistent.
 *
 * Resolve it from the {@link Container} so that a run's terraform events reach the same listeners as
 * everything else.
 *
 * @example
 * ```ts
 * const terraform = await Container.getInstance().get(TerraformUtility);
 * const { errors, plans } = await terraform.plan('./infrastructure', { json: true });
 * const report = await octo.validate(app, { errors, plans });
 * ```
 *
 * @group Utilities/Terraform
 */
export class TerraformUtility {
  /**
   * The id of the last process any instance started, so ids never repeat within one octo process.
   */
  private static lastProcessId = 0;

  private onceArgs: string[] | undefined;

  private readonly options: {
    stateCheckInIntervalInMs: number;
    terraformBinary?: string;
    terragruntBinary: string;
    timeoutInMs: number;
  };

  /**
   * The timeout the caller asked for, or undefined when they asked for none. A command that changes
   * infrastructure is bounded only by this, never by the default.
   */
  private readonly requestedTimeoutInMs: number | undefined;

  /**
   * @param options Overrides for the binaries invoked, the per-command timeout, and the state
   * check-in interval. `terragruntBinary` defaults to `terragrunt`.
   *
   * `timeoutInMs` defaults to 60 minutes for the commands that only read - `plan`, `output`, `show`.
   * `apply` and `destroy` run unbounded unless it is given: a timeout there turns a slow apply into
   * one killed part way through a mutation, and how long a stack legitimately takes is a fact about
   * that stack rather than something a default can know. What bounds them instead is the caller -
   * a CI job's own timeout, or a person at a terminal.
   *
   * `stateCheckInIntervalInMs` is how often terraform state is checked into the state provider while
   * a command runs, 10 seconds by default. Terraform rewrites it as each resource completes.
   */
  constructor(
    options: {
      stateCheckInIntervalInMs?: number;
      terraformBinary?: string;
      terragruntBinary?: string;
      timeoutInMs?: number;
    } = {},
  ) {
    this.requestedTimeoutInMs = options.timeoutInMs;
    this.options = {
      stateCheckInIntervalInMs: options.stateCheckInIntervalInMs ?? DEFAULT_STATE_CHECK_IN_INTERVAL_IN_MS,
      terraformBinary: options.terraformBinary,
      terragruntBinary: options.terragruntBinary ?? 'terragrunt',
      timeoutInMs: options.timeoutInMs ?? DEFAULT_TIMEOUT_IN_MS,
    };
  }

  /**
   * Every external resource whose presence check failed while its placeholder plans no change: what
   * it published is gone, though nothing about it changed. Each comes with its check's message.
   */
  static findMissingExternalResources(
    plans: Map<string, TerraformPlan>,
  ): { address: string; message: string; moduleId: string }[] {
    const missing: { address: string; message: string; moduleId: string }[] = [];

    for (const [moduleId, plan] of plans.entries()) {
      for (const check of plan.checks ?? []) {
        if (check.address?.kind !== 'check' || check.status !== 'fail') {
          continue;
        }

        const address = `null_resource.${check.address.name}`;
        const placeholder = (plan.resource_changes ?? []).find((change) => change.address === address);
        if (placeholder && (placeholder.change?.actions ?? []).every((action) => action === 'no-op')) {
          const message =
            check.instances?.flatMap((instance) => instance.problems ?? []).find((problem) => problem.message)
              ?.message ?? `What "${address}" published is gone!`;
          missing.push({ address, message, moduleId });
        }
      }
    }

    return missing;
  }

  /**
   * Runs `terragrunt run --all -- apply` over every generated module folder.
   *
   * **This changes real infrastructure**, and runs with `-auto-approve`. Use
   * {@link TerraformUtility.findPlannedDestroys} beforehand if a destroy needs confirming.
   *
   * @param terragruntDir The directory octo generated the module folders into.
   */
  async apply(terragruntDir: string): Promise<TerraformRawResult> {
    return this.runAll(terragruntDir, 'apply', ['-input=false', '-auto-approve', ...this.consumeArgs()]);
  }

  /**
   * Deletes the folder of each module in `moduleIds` whose terraform state holds no resources, as a
   * folder emptied from intent holds once its destroy applied. A folder still holding resources is kept.
   *
   * @param terragruntDir The directory octo generated the module folders into.
   * @param moduleIds The modules whose folders may go, such as those a commit emptied.
   * @returns The modules whose folders were deleted.
   */
  async deleteDestroyedFolders(terragruntDir: string, moduleIds: string[]): Promise<string[]> {
    const realTerragruntDir = await this.resolveRealPath(terragruntDir);
    return this.withTerraformState(realTerragruntDir, async (folderModuleIds) => {
      const deletedModuleIds: string[] = [];

      for (const moduleId of moduleIds.filter((m) => folderModuleIds.includes(m))) {
        const moduleDir = join(realTerragruntDir, moduleId);
        const stateFilePath = join(moduleDir, TERRAFORM_STATE_FILE_NAME);
        if (existsSync(stateFilePath)) {
          try {
            const state = JSON.parse(await readFile(stateFilePath, 'utf-8')) as { resources?: unknown[] };
            if (!Array.isArray(state.resources) || state.resources.length > 0) {
              continue;
            }
          } catch {
            continue;
          }
        }

        await rm(moduleDir, { force: true, recursive: true });
        deletedModuleIds.push(moduleId);
      }

      return deletedModuleIds;
    });
  }

  /**
   * Runs `terragrunt run --all -- destroy` over every generated module folder.
   *
   * **This tears down real infrastructure**, and runs with `-auto-approve`.
   */
  async destroy(terragruntDir: string): Promise<TerraformRawResult> {
    return this.runAll(terragruntDir, 'destroy', ['-input=false', '-auto-approve', ...this.consumeArgs()]);
  }

  /**
   * Every address a set of plans may destroy, across all folders. A recreate (`create` + `delete`)
   * counts, since the old object is still destroyed, and so does an action octo does not know.
   *
   * Lets a caller refuse to apply until the destroys have been shown, which {@link apply} cannot do on
   * its own because it runs with `-auto-approve`.
   */
  findPlannedDestroys(
    plans: Map<string, TerraformPlan>,
  ): { actionReason?: string; address: string; moduleId: string; tfActions: string[] }[] {
    const destroys: { actionReason?: string; address: string; moduleId: string; tfActions: string[] }[] = [];

    for (const [moduleId, plan] of plans.entries()) {
      for (const resourceChange of plan.resource_changes ?? []) {
        const tfActions = resourceChange.change?.actions ?? [];
        const isDestroy = tfActions.some((action) => !NON_DESTROYING_PLAN_ACTIONS.has(action));
        if (resourceChange.mode !== 'data' && isDestroy) {
          destroys.push({
            ...(resourceChange.action_reason ? { actionReason: resourceChange.action_reason } : {}),
            address: resourceChange.address,
            moduleId,
            tfActions,
          });
        }
      }
    }

    return destroys;
  }

  /**
   * Returns the immediate sub-directories of `terragruntDir` that look like generated module
   * folders (they contain a `terragrunt.hcl`). Each folder name is the octo `moduleId`.
   */
  async listModuleFolders(terragruntDir: string): Promise<string[]> {
    let entries: Dirent[];
    try {
      entries = await readdir(terragruntDir, { withFileTypes: true });
    } catch (error) {
      // A generate that produced no resources never creates the directory — that is "no module
      // folders", not an error.
      if (error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const moduleIds: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }
      const folderEntries = await readdir(join(terragruntDir, entry.name));
      if (folderEntries.includes('terragrunt.hcl')) {
        moduleIds.push(entry.name);
      }
    }
    return moduleIds.sort();
  }

  /**
   * Reads the outputs of every generated module folder.
   *
   * @param terragruntDir The directory octo generated the module folders into.
   * @param options Pass `{ json: true }` to get the outputs parsed and keyed by `moduleId`, which is
   * the shape {@link Octo.commit} takes. Without it, terragrunt's output goes out only as events.
   */
  output(terragruntDir: string, options: { json: true }): Promise<Map<string, TerraformOutputs>>;
  /**
   * @internal
   */
  output(terragruntDir: string, options?: { json?: false }): Promise<TerraformRawResult>;
  /**
   * @internal
   */
  async output(
    terragruntDir: string,
    options: { json?: boolean } = {},
  ): Promise<TerraformRawResult | Map<string, TerraformOutputs>> {
    if (!options.json) {
      return this.runAll(terragruntDir, 'output', this.consumeArgs());
    }

    this.consumeArgs();
    const realTerragruntDir = await this.resolveRealPath(terragruntDir);
    return this.withTerraformState(realTerragruntDir, async (moduleIds) => {
      const outputs = new Map<string, TerraformOutputs>();
      for (const moduleId of moduleIds) {
        outputs.set(moduleId, await this.readOutputs(join(realTerragruntDir, moduleId)));
      }
      return outputs;
    });
  }

  /**
   * Plans every generated module folder.
   *
   * @param terragruntDir The directory octo generated the module folders into.
   * @param options Pass `{ json: true }` to get the plans parsed and keyed by `moduleId`, which is
   * the shape {@link Octo.validate} takes - along with the `errors` of any folder that could not be
   * planned. Without it, terragrunt's output goes out only as events.
   */
  plan(terragruntDir: string, options: { json: true }): Promise<TerraformPlanResult>;
  /**
   * @internal
   */
  plan(terragruntDir: string, options?: { json?: false }): Promise<TerraformRawResult>;
  /**
   * @internal
   */
  async plan(
    terragruntDir: string,
    options: { json?: boolean } = {},
  ): Promise<TerraformPlanResult | TerraformRawResult> {
    if (!options.json) {
      return this.runAll(terragruntDir, 'plan', ['-input=false', ...this.consumeArgs()]);
    }

    const composedArgs = this.consumeArgs();
    const realTerragruntDir = await this.resolveRealPath(terragruntDir);
    return this.withTerraformState(realTerragruntDir, (moduleIds) =>
      this.readPlans(realTerragruntDir, moduleIds, composedArgs),
    );
  }

  /**
   * To append extra CLI arguments to the *next* command only. Returns `this`, so it chains.
   */
  setArgsOnce(args: string[]): this {
    this.onceArgs = args;
    return this;
  }
  /**
   * Runs `terragrunt run --all -- validate` over every generated module folder, checking the generated
   * HCL is well-formed. Unrelated to {@link Octo.validate}, which compares plans against intent.
   */
  async validate(terragruntDir: string): Promise<TerraformRawResult> {
    return this.runAll(terragruntDir, 'validate', this.consumeArgs());
  }
  /**
   * Runs `file` with `args`, handing each chunk it writes to `onChunk` as it arrives. Keeps its whole
   * stdout only when `keepStdout` asks for it, and the last {@link STDERR_TAIL_LENGTH} characters of its
   * stderr, so a process writing for an hour holds no more memory than one writing for a second.
   */
  protected spawnAsync(
    file: string,
    args: string[],
    options: { cwd?: string; env: NodeJS.ProcessEnv; keepStdout: boolean; timeout?: number },
    onChunk: (text: string, stream: 'stderr' | 'stdout') => void,
  ): Promise<{ stderr: string; stdout: string }> {
    return new Promise((resolve, reject) => {
      let stderr = '';
      let stdout = '';

      const child = spawn(file, args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: options.timeout,
      });

      // Decode as text, so a character split across two chunks arrives whole.
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        if (options.keepStdout) {
          stdout += chunk;
        }
        onChunk(chunk, 'stdout');
      });
      child.stderr.on('data', (chunk: string) => {
        stderr = (stderr + chunk).slice(-STDERR_TAIL_LENGTH);
        onChunk(chunk, 'stderr');
      });

      child.on('error', (error) => reject(Object.assign(error, { stderr, stdout })));
      child.on('close', (code, signal) => {
        if (code === 0) {
          resolve({ stderr, stdout });
        } else {
          const reason = signal ? `killed by ${signal}` : `exit ${code}`;
          reject(Object.assign(new Error(`Command failed (${reason})`), { code: code ?? undefined, stderr, stdout }));
        }
      });
    });
  }

  /**
   * The environment a terragrunt command runs with, carrying the terraform binary override.
   */
  private buildEnv(): NodeJS.ProcessEnv {
    const env = { ...process.env };
    env.TG_PROVIDER_CACHE ??= '1'; // Enable Terragrunt shared provider cache by default.
    // Lay out Terragrunt's log lines without a time of their own.
    delete env.TG_LOG_FORMAT;
    env.TG_LOG_CUSTOM_FORMAT = TERRAGRUNT_LOG_FORMAT;
    // Resolves the paths a generated folder names relative to the project root. Terragrunt runs
    // terraform from a copy of the folder, so terraform cannot work the root out for itself.
    env[`TF_VAR_${PROJECT_ROOT_VARIABLE_NAME}`] ??= process.cwd();
    if (this.options.terraformBinary) {
      env.TG_TF_PATH = this.options.terraformBinary;
    }
    return env;
  }

  /**
   * Takes the arguments set by {@link TerraformUtility.setArgsOnce}, clearing them.
   */
  private consumeArgs(): string[] {
    const args = this.onceArgs ?? [];
    this.onceArgs = undefined;
    return args;
  }

  /**
   * Describes why a run failed, as the message of the error that failed it.
   */
  private describePlanFailure(error: unknown): string {
    return ((error as { message?: string }).message || String(error)).trim();
  }

  /**
   * The `terragrunt run --all` invocation itself, wrapped in its started/finished pair. `runFlags` are
   * terragrunt's own flags for the run, placed before the command. Every run writes terragrunt's run
   * report, which `onReport` receives, empty where the run wrote none, before the run returns or throws.
   * A failed run throws a {@link TerraformCommandError} whose message names each unit the report says failed.
   */
  private async invokeRunAll(
    terragruntDir: string,
    moduleIds: string[],
    command: string,
    commandArgs: string[],
    runFlags: string[] = [],
    onReport?: (report: RunReport) => void,
  ): Promise<TerraformRawResult> {
    const args = [
      '--non-interactive',
      '--no-color',
      '--working-dir',
      terragruntDir,
      'run',
      '--all',
      ...runFlags,
      '--',
      command,
      ...commandArgs,
    ];

    const eventService = EventService.getInstance();
    const startedAt = Date.now();
    eventService.emit(new TerraformCommandStartedEvent(command, { command, dir: terragruntDir }));

    let exitCode = 0;
    let reportDir: string | undefined;
    let reportFilePath = '';
    try {
      // Terragrunt refuses a directory holding no module folders, which a generate without resources leaves.
      if (moduleIds.length === 0) {
        onReport?.(new Map());
        return { args, exitCode };
      }

      // Have the run report each unit's result, to name what failed.
      reportDir = await mkdtemp(join(tmpdir(), 'octo-report-'));
      reportFilePath = join(reportDir, 'report.json');
      args.splice(args.indexOf('--'), 0, '--report-file', reportFilePath);

      await this.runProcess(this.options.terragruntBinary, args, {
        command,
        dir: terragruntDir,
        timeout: MUTATING_COMMANDS.has(command) ? this.requestedTimeoutInMs : this.options.timeoutInMs,
      });
      onReport?.(await this.readRunReport(reportFilePath));
      return { args, exitCode };
    } catch (error) {
      exitCode = (error as { exitCode?: number }).exitCode ?? -1;
      if (!reportDir) {
        throw error;
      }

      const report = await this.readRunReport(reportFilePath);
      onReport?.(report);
      throw this.nameFailedUnits(error as TerraformCommandError, terragruntDir, report);
    } finally {
      if (reportDir) {
        await rm(reportDir, { force: true, recursive: true });
      }
      eventService.emit(
        new TerraformCommandFinishedEvent(command, {
          command,
          dir: terragruntDir,
          durationInMs: Date.now() - startedAt,
          exitCode,
        }),
      );
    }
  }

  /**
   * Moves the terraform state of every move the last generate recorded out of its old module folder
   * into its new one, with `terraform state mv`, and copies the moved resources' outputs along, since
   * folders depending on the new one read them there. An address the old folder's state does not hold,
   * or the new one's already holds, is skipped, which is what a move already made leaves behind.
   * Records in `originalStates` what each state file held before its first move, `undefined` where none
   * existed.
   */
  private async moveStates(
    terragruntDir: string,
    moduleIds: string[],
    originalStates: Map<string, Buffer | undefined>,
  ): Promise<void> {
    const terraformStateService = await Container.getInstance().get(TerraformStateService);
    const moves = await terraformStateService.getRecordedMoves();

    const readAddresses = async (stateFilePath: string): Promise<Set<string>> => {
      try {
        const state = JSON.parse(await readFile(stateFilePath, 'utf-8')) as {
          resources?: { mode: string; name: string; type: string }[];
        };
        return new Set((state.resources ?? []).filter((r) => r.mode === 'managed').map((r) => `${r.type}.${r.name}`));
      } catch {
        return new Set();
      }
    };

    let tempDir: string | undefined;
    try {
      for (const { addresses, fromModuleId, moduleId, outputs } of moves) {
        if (!moduleIds.includes(fromModuleId) || !moduleIds.includes(moduleId)) {
          continue;
        }

        // Find the addresses still to move.
        const fromStateFilePath = resolve(terragruntDir, fromModuleId, TERRAFORM_STATE_FILE_NAME);
        const toStateFilePath = resolve(terragruntDir, moduleId, TERRAFORM_STATE_FILE_NAME);
        const [fromAddresses, toAddresses] = await Promise.all([
          readAddresses(fromStateFilePath),
          readAddresses(toStateFilePath),
        ]);
        const movableAddresses = addresses.filter(({ from, to }) => fromAddresses.has(from) && !toAddresses.has(to));
        if (movableAddresses.length === 0) {
          continue;
        }

        // Keep what both state files held before their first move.
        for (const stateFilePath of [fromStateFilePath, toStateFilePath]) {
          if (!originalStates.has(stateFilePath)) {
            originalStates.set(stateFilePath, existsSync(stateFilePath) ? await readFile(stateFilePath) : undefined);
          }
        }

        // Move each address, writing terraform's backups outside the module folders.
        tempDir ??= await mkdtemp(join(tmpdir(), 'octo-tfstate-'));
        for (const { from, to } of movableAddresses) {
          await this.runIn(tempDir, this.options.terraformBinary ?? 'terraform', [
            'state',
            'mv',
            '-lock=false',
            `-state=${fromStateFilePath}`,
            `-state-out=${toStateFilePath}`,
            `-backup=${join(tempDir, `${fromModuleId}-${from}.backup`)}`,
            `-backup-out=${join(tempDir, `${moduleId}-${to}.backup`)}`,
            from,
            to,
          ]);
        }

        // Copy the outputs the moved resources published.
        const fromState = JSON.parse(await readFile(fromStateFilePath, 'utf-8')) as {
          outputs?: Record<string, unknown>;
        };
        const toState = JSON.parse(await readFile(toStateFilePath, 'utf-8')) as {
          outputs?: Record<string, unknown>;
          serial: number;
        };
        toState.outputs ??= {};
        for (const { from, to } of outputs) {
          if (fromState.outputs?.[from] !== undefined && toState.outputs[to] === undefined) {
            toState.outputs[to] = fromState.outputs[from];
          }
        }
        toState.serial++;
        await writeFile(toStateFilePath, JSON.stringify(toState, null, 2));
      }
    } finally {
      if (tempDir) {
        await rm(tempDir, { force: true, recursive: true });
      }
    }
  }

  /**
   * The error of a failed run, with a message naming each unit the run `report` says failed, and the
   * cause it gives, and the terraform log. The error as it is when the report names none.
   */
  private nameFailedUnits(
    error: TerraformCommandError,
    terragruntDir: string,
    report: RunReport,
  ): TerraformCommandError {
    const causes = [...report.values()]
      .filter((unit) => unit.Result === 'failed')
      .map((unit) => `${unit.Name}: ${(unit.Cause || unit.Reason || unit.Result).trim()}`);
    if (causes.length === 0) {
      return error;
    }

    const message =
      `Failed to run "${this.options.terragruntBinary} ${error.args.join(' ')}" in "${terragruntDir}" ` +
      `(exit ${error.exitCode})!\n${causes.join('\n')}\n` +
      "The full output is in the command's terraform log.";
    return new TerraformCommandError(message, error.args, error.exitCode, error.stdout, error.stderr);
  }

  /**
   * Reads the outputs of one module folder from the terraform state checked out into it, in the shape
   * `terraform output -json` prints. A folder with no state has no outputs.
   *
   * @throws {@link TerraformFormatError} When the state or an output in it is not in a format octo reads.
   */
  private async readOutputs(moduleDir: string): Promise<TerraformOutputs> {
    const stateFilePath = join(moduleDir, TERRAFORM_STATE_FILE_NAME);
    if (!existsSync(stateFilePath)) {
      return {};
    }

    let state: { outputs?: unknown };
    try {
      state = JSON.parse(await readFile(stateFilePath, 'utf-8'));
    } catch {
      throw new TerraformFormatError('Terraform state is not in a format octo reads!', moduleDir);
    }

    const outputs = state.outputs ?? {};
    const isOutput = (output: unknown): boolean => typeof output === 'object' && output !== null && 'value' in output;
    if (typeof outputs !== 'object' || outputs === null || !Object.values(outputs).every(isOutput)) {
      throw new TerraformFormatError('Terraform outputs are not in a format octo reads!', moduleDir);
    }
    return outputs as TerraformOutputs;
  }

  /**
   * Plans every folder in `moduleIds` with one `terragrunt run --all -- plan`, which runs them in
   * parallel in dependency order and writes each plan as JSON. A folder failing does not stop the
   * others; its error is the cause terragrunt's run report gives for it, or the message of the run's
   * own failure where the report misses it.
   */
  private async readPlans(
    terragruntDir: string,
    moduleIds: string[],
    composedArgs: string[],
  ): Promise<TerraformPlanResult> {
    const errors = new Map<string, string>();
    const plans = new Map<string, TerraformPlan>();
    const tempDir = await mkdtemp(join(tmpdir(), 'octo-tfplan-'));
    const planDir = join(tempDir, 'plans');

    try {
      // Plan every folder, keeping a failure of the run as the error of any folder the report misses.
      let runFailure: string | undefined;
      let report: RunReport = new Map();
      try {
        await this.invokeRunAll(
          terragruntDir,
          moduleIds,
          'plan',
          ['-input=false', ...composedArgs],
          ['--queue-ignore-errors', '--json-out-dir', planDir],
          (runReport) => {
            report = runReport;
          },
        );
      } catch (error) {
        runFailure = this.describePlanFailure(error);
      }

      // Read each folder's result.
      for (const moduleId of moduleIds) {
        const unit = report.get(moduleId);
        if (unit && unit.Result !== 'succeeded') {
          errors.set(moduleId, (unit.Cause || unit.Reason || runFailure || `Plan ${unit.Result}!`).trim());
          continue;
        }

        let plan: TerraformPlan;
        try {
          plan = JSON.parse(await readFile(join(planDir, moduleId, 'tfplan.json'), 'utf-8')) as TerraformPlan;
        } catch {
          errors.set(moduleId, runFailure ?? 'Terraform wrote no plan!');
          continue;
        }

        // Refuse a plan in a format octo was not written against.
        if (!/^1\./.test(String(plan.format_version))) {
          errors.set(moduleId, `Terraform plan format version "${plan.format_version}" is not one octo reads (1.x)!`);
          continue;
        }
        plans.set(moduleId, plan);
      }

      return { errors, plans };
    } finally {
      await rm(tempDir, { force: true, recursive: true });
    }
  }

  /**
   * Each unit of a terragrunt run report, keyed by its folder name. A report never written is empty.
   */
  private async readRunReport(reportFilePath: string): Promise<RunReport> {
    let units: RunReportUnit[];
    try {
      units = JSON.parse(await readFile(reportFilePath, 'utf-8'));
    } catch {
      return new Map();
    }
    return new Map(units.map((unit) => [unit.Name, unit]));
  }

  /**
   * The directory with every symbolic link on its path resolved, or the directory as given when it does
   * not exist. Terragrunt drops `dependency` blocks when its working directory is reached through a
   * symbolic link, as macOS's temporary directory is.
   */
  private async resolveRealPath(dir: string): Promise<string> {
    try {
      return await realpath(dir);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return dir;
      }
      throw error;
    }
  }

  /**
   * Writes back what each state file held before {@link TerraformUtility.moveStates}, deleting one that
   * did not exist.
   */
  private async restoreStates(originalStates: Map<string, Buffer | undefined>): Promise<void> {
    for (const [stateFilePath, data] of originalStates.entries()) {
      if (data === undefined) {
        await rm(stateFilePath, { force: true });
      } else {
        await writeFile(stateFilePath, data);
      }
    }
  }

  /**
   * Runs `terragrunt run --all -- <command>` across every module folder under `terragruntDir`, with
   * the terraform state of every folder checked out around it.
   */
  private async runAll(terragruntDir: string, command: string, commandArgs: string[]): Promise<TerraformRawResult> {
    const realTerragruntDir = await this.resolveRealPath(terragruntDir);
    return this.withTerraformState(
      realTerragruntDir,
      (moduleIds) => this.invokeRunAll(realTerragruntDir, moduleIds, command, commandArgs),
      { keepMoves: MUTATING_COMMANDS.has(command) },
    );
  }

  /**
   * Runs `binary` with `args` in `dir`. Its stdout is returned only when it is asked for JSON, which is
   * the output octo reads; every other process's output goes out only as events.
   */
  private async runIn(dir: string, binary: string, args: string[]): Promise<{ stdout: string }> {
    return this.runProcess(binary, args, { command: args[0], cwd: dir, dir, timeout: this.options.timeoutInMs });
  }

  /**
   * Runs one process. Every terraform and terragrunt process octo starts goes through here, and goes out
   * as events: a {@link TerraformProcessStartedEvent}, a {@link TerraformProcessOutputEvent} for each
   * chunk it writes, and a {@link TerraformProcessExitedEvent}, all named after `command`.
   *
   * @throws {@link TerraformCommandError} When the process cannot start or exits non-zero.
   */
  private async runProcess(
    binary: string,
    args: string[],
    { command, cwd, dir, timeout }: { command: string; cwd?: string; dir: string; timeout?: number },
  ): Promise<{ stdout: string }> {
    const eventService = EventService.getInstance();
    const processId = ++TerraformUtility.lastProcessId;
    eventService.emit(new TerraformProcessStartedEvent(command, { args, binary, dir, processId }));

    let exitCode = 0;
    try {
      const { stdout } = await this.spawnAsync(
        binary,
        args,
        { cwd, env: this.buildEnv(), keepStdout: args.includes('-json'), timeout },
        (text, stream) => eventService.emit(new TerraformProcessOutputEvent(command, { processId, stream, text })),
      );
      return { stdout };
    } catch (error) {
      const commandError = this.toTerraformCommandError(binary, args, dir, error);
      exitCode = commandError.exitCode;
      throw commandError;
    } finally {
      eventService.emit(new TerraformProcessExitedEvent(command, { exitCode, processId }));
    }
  }

  /**
   * Wraps whatever a failed spawn threw into a {@link TerraformCommandError}, whose message holds the
   * spawn's own message, never its stderr, and names the terraform log.
   */
  private toTerraformCommandError(binary: string, args: string[], dir: string, error: unknown): TerraformCommandError {
    const e = error as { code?: number | string; message?: string; stderr?: string; stdout?: string };
    const exitCode = typeof e.code === 'number' ? e.code : -1;
    const message =
      `Failed to run "${binary} ${args.join(' ')}" in "${dir}" (exit ${exitCode}): ` +
      `${e.message || String(error)}\n` +
      "The full output is in the command's terraform log.";
    return new TerraformCommandError(message, args, exitCode, e.stdout ?? '', e.stderr ?? '');
  }

  /**
   * Checks every module folder's terraform state out of Octo's state provider, moves the state of every
   * resource generate moved between folders, runs `body`, and checks the state back in.
   *
   * Only a command that changes infrastructure (`keepMoves`) checks the moves in. Any other runs on them
   * and puts back what the state files held before, so a move nobody applied never reaches the provider.
   *
   * The check-in runs on the way out of a failure as much as a success, because what terraform has
   * already built is real whether or not the command that built it returned cleanly. A timer checks
   * in through the command as well, bounding what a killed runner loses.
   *
   * A failed command keeps its own error when the check-in after it fails too; the check-in's error
   * is printed on stderr. The folder's state is ahead of the provider's then, and the next run keeps
   * it and checks it in.
   */
  private async withTerraformState<T>(
    terragruntDir: string,
    body: (moduleIds: string[]) => Promise<T>,
    { keepMoves = false }: { keepMoves?: boolean } = {},
  ): Promise<T> {
    const terraformStateService = await Container.getInstance().get(TerraformStateService);
    const moduleIds = await this.listModuleFolders(terragruntDir);
    const originalStates = new Map<string, Buffer | undefined>();

    await terraformStateService.checkOut(terragruntDir, moduleIds);

    const checkIn = async (): Promise<void> => {
      terraformStateService.stopPeriodicCheckIn();
      if (!keepMoves) {
        await this.restoreStates(originalStates);
      }
      await terraformStateService.checkIn(terragruntDir, moduleIds);
    };

    let result: T;
    try {
      await this.moveStates(terragruntDir, moduleIds, originalStates);
      if (keepMoves || originalStates.size === 0) {
        terraformStateService.startPeriodicCheckIn(terragruntDir, moduleIds, this.options.stateCheckInIntervalInMs);
      }

      result = await body(moduleIds);
    } catch (error) {
      // Keep the error of the command, which is the one the user has to act on.
      await checkIn().catch((checkInError) => {
        process.stderr.write(`Failed to check terraform state in: ${checkInError?.message ?? String(checkInError)}\n`);
      });
      throw error;
    }

    await checkIn();
    return result;
  }
}

/**
 * @internal
 */
@Factory<TerraformUtility>(TerraformUtility)
export class TerraformUtilityFactory {
  private static instance: TerraformUtility;

  /**
   * @internal
   */
  static async create(
    options: ConstructorParameters<typeof TerraformUtility>[0] = {},
    forceNew: boolean = false,
  ): Promise<TerraformUtility> {
    if (!this.instance) {
      this.instance = new TerraformUtility(options);
    }

    if (forceNew) {
      this.instance = new TerraformUtility(options);
    }

    return this.instance;
  }
}
