import { resolve } from 'path';
import {
  AppLockError,
  ApplyRefusedTransactionError,
  Container,
  StateManagementService,
  TerraformUtility,
} from '@quadnix/octo';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo apply`.
 *
 * @group CLI/apply
 */
export type ApplyCommandArguments = {
  /**
   * One destroy to let through, as `<folder>/<address>`, the way a refused apply prints it. Repeat the flag for each;
   * the apply then lets exactly those through and still refuses any other.
   */
  allowDestroy?: string[];

  /**
   * Skips the destroy check and lets every destroy through, `false` by default. Also written `--auto-approve`.
   */
  autoApprove?: boolean;

  /**
   * The app lock ID `octo lock` printed. By default, the lock this app holds when it was taken in this state
   * directory.
   */
  lockId?: string;

  /**
   * The Terraform or OpenTofu binary Terragrunt invokes, such as `tofu`, set as `TG_TF_PATH`. Terragrunt's own
   * choice by default.
   */
  terraformBinary?: string;

  /**
   * The Terragrunt binary to run, `terragrunt` by default.
   */
  terragruntBinary?: string;

  /**
   * The generated directory to apply, `.octo-tf` by default.
   */
  terragruntDir: string;

  /**
   * A time limit for the apply, in milliseconds. None by default, since a limit that fires part way through leaves
   * infrastructure half changed; the plans it runs first stop after 60 minutes unless this is given.
   */
  timeoutInMs?: number;
};

/**
 * Plans the directory and prints anything the apply would destroy, marking each destroy of a resource
 * the last commit recorded as losing data. The `null_resource` of an external resource is let through
 * unless that resource loses data, since octo, not its destroy, decides what happens to the resource.
 * A destroy named in `allowedDestroys`, as `<folder>/<address>`, is let through too.
 *
 * Returns the error that refuses the apply: something would be destroyed, or a folder would not plan and
 * so nothing can be said about what it would destroy. Returns `undefined` when it may.
 */
async function findDestroyRefusal(
  terraformUtility: TerraformUtility,
  stateManagementService: StateManagementService,
  resolvedDir: string,
  allowedDestroys: string[],
): Promise<ApplyRefusedTransactionError | undefined> {
  const { errors, plans } = await terraformUtility.plan(resolvedDir, { json: true });

  if (errors.size > 0) {
    for (const [moduleId, error] of errors.entries()) {
      console.error(chalk.red(`ERROR [${moduleId}] Terraform failed to plan:\n${error}`));
    }

    return new ApplyRefusedTransactionError(
      'Cannot check this apply for destroys because the folders above would not plan. ' +
        'Fix them, or pass --auto-approve to apply anyway!',
      'unplanned',
    );
  }

  const destroys = terraformUtility.findPlannedDestroys(plans);
  if (destroys.length === 0) {
    return undefined;
  }

  // Find the addresses whose destroy loses data, and those of external resources that lose none.
  const { userData } = await stateManagementService.getResourceState(
    stateManagementService.actualResourceStateFileName,
  );
  const mappings = userData.terraformResources ?? [];
  const dataLossAddresses = new Set(
    mappings.flatMap((mapping) => (mapping.dataAddresses ?? []).map((address) => `${mapping.moduleId} ${address}`)),
  );
  const externalAddresses = new Set(
    mappings
      .filter((mapping) => mapping.external)
      .flatMap((mapping) => mapping.terraformAddresses.map((address) => `${mapping.moduleId} ${address}`))
      .filter((address) => !dataLossAddresses.has(address)),
  );

  // An external resource's placeholder holds nothing, so replacing one an action failed to create loses
  // nothing; what it stands for is deleted only at commit.
  const refusedDestroys = destroys.filter(
    (destroy) =>
      !externalAddresses.has(`${destroy.moduleId} ${destroy.address}`) &&
      !(destroy.address.startsWith('null_resource.') && destroy.actionReason === 'replace_because_tainted') &&
      !allowedDestroys.includes(`${destroy.moduleId}/${destroy.address}`),
  );
  if (refusedDestroys.length === 0) {
    return undefined;
  }

  console.error(chalk.red('This apply would DESTROY:'));

  for (const destroy of refusedDestroys.sort((a, b) => a.address.localeCompare(b.address))) {
    const dataLoss = dataLossAddresses.has(`${destroy.moduleId} ${destroy.address}`)
      ? ' - the data it holds is lost with it'
      : '';
    const unknownAction = destroy.tfActions.includes('delete')
      ? ''
      : ' - an action octo does not know, which may destroy it';
    console.error(
      chalk.red(
        `  [${destroy.moduleId}] ${destroy.address} (${destroy.tfActions.join(', ')})${dataLoss}${unknownAction}`,
      ),
    );
  }

  // Each destroy's approval, ready to paste.
  console.error(chalk.red('\nTo approve exactly these, re-run with:'));
  for (const destroy of refusedDestroys) {
    console.error(chalk.red(`  --allowDestroy '${destroy.moduleId}/${destroy.address}'`));
  }

  return new ApplyRefusedTransactionError(
    'Refusing to apply. Run "octo validate" to see why each of these is being destroyed, ' +
      'then re-run with --allowDestroy for each one you mean, or --auto-approve for all of them!',
    'destroys',
  );
}

/**
 * `octo apply`, step 3 of a run and the only command that changes live infrastructure. Run it after `generate` and
 * `validate`, holding the app lock `octo lock` took; it runs Terragrunt over the generated folders, which applies them
 * in the order their dependencies need, and never stops to ask for a yes. It does not release the lock, because the
 * apply is the middle of a run and `commit` is the end of it.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names, and loads its modules
 * only to check every account's credentials have not ended; it reads no model or resource state.
 * Terraform's own state is checked out of the definition's state provider and back into it around the apply. It
 * verifies the lock before planning, so a run without it fails having done nothing. Applying a folder holding an
 * external resource runs `octo run-action` and `octo get-response` for it, and `apply` puts the `octo` binary on the
 * `PATH` for that.
 *
 * Before applying, it plans every folder, and refuses when a folder cannot be planned or the plan would destroy
 * anything `--allowDestroy` does not name, unless `--autoApprove` is passed. The refusal lists each destroy on stderr,
 * marking one that loses the data it holds, a table or a bucket, with `- the data it holds is lost with it`, and ends
 * with one `--allowDestroy '<folder>/<address>'` per destroy, ready to paste.
 *
 * Nothing goes to stdout; Terraform's progress reaches stderr through the definition's listeners. An apply that
 * fails part way prints the `octo commit --partial` that records what it did build, with this run's directory and
 * lock ID already in it; one that fails before applying anything does not, because there is nothing to record.
 *
 * @example
 * ```bash
 * npm run octo:apply
 * npm run octo:apply -- --allowDestroy 'receipts-module/aws_s3_bucket.bucket-shop-receipts'
 * ```
 *
 * @group CLI/apply
 */
export const applyCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('terragruntDir', {
        default: OctoUtility.DEFAULT_TERRAGRUNT_DIR,
        description: 'The generated Terragrunt directory to apply.',
        type: 'string',
      })
      .option('lockId', {
        demandOption: false,
        description: 'The app lock ID from `octo lock`.',
        type: 'string',
      })
      .option('allowDestroy', {
        demandOption: false,
        description: 'A destroy to let through, as <folder>/<address>. Repeat it for each.',
        string: true,
        type: 'array',
      })
      .option('autoApprove', {
        default: false,
        demandOption: false,
        description: 'Apply without checking the plan for destroys.',
        type: 'boolean',
      })
      .option('terraformBinary', {
        demandOption: false,
        description: 'Override the terraform/tofu binary terragrunt should invoke (sets TG_TF_PATH).',
        type: 'string',
      })
      .option('terragruntBinary', {
        demandOption: false,
        description: 'Override the terragrunt binary/path to invoke.',
        type: 'string',
      })
      .option('timeoutInMs', {
        demandOption: false,
        description: 'Override the per-command timeout, in milliseconds.',
        type: 'number',
      });
  },
  command: 'apply',
  describe: 'Step 3: apply the generated Terraform in the Terragrunt directory.',
  handler: async (argv: ArgumentsCamelCase<ApplyCommandArguments>): Promise<void> => {
    const {
      allowDestroy = [],
      autoApprove,
      lockId,
      terraformBinary,
      terragruntBinary,
      terragruntDir,
      timeoutInMs,
    } = argv;
    const resolvedDir = resolve(process.cwd(), terragruntDir);

    OctoUtility.prepareCallbackEnvironment();

    // Set once terragrunt starts applying, after which some of what was asked for may be built.
    let isApplying = false;
    let runLockId = lockId;

    await OctoUtility.runCommand(
      'apply',
      async () => {
        const { octo, stateCheckInIntervalInMs } = await OctoUtility.bootOcto();

        // The lock is verified before anything is planned, so a run without it fails having done
        // nothing. It is released by `octo commit`, not here - the apply is the middle of a run.
        // Without a lock id, the lock this app holds is the run's.
        const stateManagementService = await Container.getInstance().get(StateManagementService);
        runLockId ??= await stateManagementService.getAppLock();
        if (runLockId === undefined || !(await stateManagementService.isAppLocked(runLockId))) {
          throw new AppLockError('App is not locked! Run "octo lock" first.', { reason: 'not-held' });
        }

        // An apply outlasting a sign-in fails the folders still running, so it needs credentials that last.
        await octo.assertCredentials();

        const terraformUtility = await Container.getInstance().get<TerraformUtility, any>(TerraformUtility, {
          args: [{ stateCheckInIntervalInMs, terraformBinary, terragruntBinary, timeoutInMs }, true],
        });

        // The underlying apply runs `-auto-approve` and validate is optional, so without an explicit
        // opt-in, plan first and refuse to destroy anything the user has not been shown. What is at
        // stake is the data inside a resource terraform recreates; octo's own state stays consistent
        // either way.
        const refusal = autoApprove
          ? undefined
          : await findDestroyRefusal(terraformUtility, stateManagementService, resolvedDir, allowDestroy);
        if (refusal !== undefined) {
          throw refusal;
        }

        // Terragrunt's output goes out as events as it is written, which the listeners print and record.
        isApplying = true;
        await terraformUtility.apply(resolvedDir);
      },
      // An apply that got this far may have built some of what was asked for, and only a commit
      // records that.
      () =>
        isApplying
          ? 'This apply may have built part of what you asked for. Run "octo commit --partial' +
            (terragruntDir === OctoUtility.DEFAULT_TERRAGRUNT_DIR ? '' : ` --terragruntDir ${terragruntDir}`) +
            (lockId === undefined ? '' : ` --lockId ${runLockId}`) +
            '" to record that and release the lock, then fix what failed and run again.'
          : undefined,
    );
  },
};
