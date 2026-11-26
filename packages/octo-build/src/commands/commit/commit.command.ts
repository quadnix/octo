import { resolve } from 'path';
import {
  AppLockError,
  Container,
  PendingModulesTransactionError,
  StateManagementService,
  TerraformUtility,
} from '@quadnix/octo';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo commit`.
 *
 * @group CLI/commit
 */
export type CommitCommandArguments = {
  /**
   * The app lock ID `octo lock` printed, released when the commit succeeds. By default, the lock this app holds when
   * it was taken in this state directory.
   */
  lockId?: string;

  /**
   * Records what did apply, after an apply that failed, `false` by default. It commits only the folders whose plan is
   * now empty, and within those every resource whose outputs all resolved; every other resource, and every resource
   * standing on one, keeps what the last commit recorded of it, or stays out of Octo's state if it was never
   * committed, and comes back as a warning naming what was skipped.
   */
  partial?: boolean;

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
   * The generated directory, after an apply, `.octo-tf` by default.
   */
  terragruntDir: string;

  /**
   * A time limit for each Terragrunt command, in milliseconds, 60 minutes by default.
   */
  timeoutInMs?: number;
};

/**
 * `octo commit`, step 4 of a run and the end of it: it records what the apply produced, the IDs, ARNs and endpoints
 * only the cloud could know, into Octo's state, and releases the app lock. Run it after every `apply`; a skipped
 * commit leaves Octo believing none of it exists. It reads the definition file, `octo.yaml` or the file
 * `OCTO_DEFINITION_FILE_PATH` names, and needs credentials that have not ended.
 *
 * It plans every folder, the same plan `validate` runs, then reads every folder's Terraform outputs. It records all
 * or nothing: a folder whose plan still holds changes, which would record a change that never reached the cloud, or
 * a missing or null output, fails it before any state is written. A commit that fails keeps the lock: fix what it
 * reported and run it again. After an apply that failed part way, `--partial` records the part that did apply.
 *
 * Nothing goes to stdout; the commit report and its warnings go to stderr. It deletes each emptied folder whose
 * destroy it committed, naming it on stderr.
 *
 * @example
 * ```bash
 * npm run octo:commit
 * npm run octo:commit -- --partial
 * ```
 *
 * @group CLI/commit
 */
export const commitCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('terragruntDir', {
        default: OctoUtility.DEFAULT_TERRAGRUNT_DIR,
        description: 'The generated Terragrunt directory, after an apply.',
        type: 'string',
      })
      .option('lockId', {
        demandOption: false,
        description: 'The app lock ID from `octo lock`, released when the commit succeeds.',
        type: 'string',
      })
      .option('partial', {
        default: false,
        demandOption: false,
        description: 'Record what did apply, after an apply that failed.',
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
  command: 'commit',
  describe: "Step 4: record the results of a Terraform apply back into Octo's state.",
  handler: async (argv: ArgumentsCamelCase<CommitCommandArguments>): Promise<void> => {
    const { lockId, partial, terraformBinary, terragruntBinary, terragruntDir, timeoutInMs } = argv;
    const resolvedDir = resolve(process.cwd(), terragruntDir);

    await OctoUtility.runCommand('commit', async () => {
      // The plan below reads every `data "external"`, and each one shells back out to `octo get-response`.
      OctoUtility.prepareCallbackEnvironment();

      const { app, octo } = await OctoUtility.bootOcto();
      await octo.assertCredentials();

      const terraformUtility = await Container.getInstance().get<TerraformUtility, any>(TerraformUtility, {
        args: [{ terraformBinary, terragruntBinary, timeoutInMs }, true],
      });

      // Read the outputs of every folder from its terraform state.
      const outputs = await terraformUtility.output(resolvedDir, { json: true });

      // A folder whose apply failed still reads the outputs of its last apply, which would record what
      // never reached the cloud, so only a folder whose plan is now empty is applied. A partial commit
      // leaves the others out; a full one refuses while any remain.
      const { errors, plans } = await terraformUtility.plan(resolvedDir, { json: true });
      const pendingModuleIds = [...new Set([...plans.keys(), ...errors.keys()])].filter(
        (moduleId) =>
          errors.has(moduleId) ||
          !(plans.get(moduleId)?.resource_changes ?? []).every(
            (resourceChange) =>
              resourceChange.mode === 'data' ||
              (resourceChange.change?.actions ?? []).every((action) => action === 'no-op' || action === 'read'),
          ),
      );
      if (partial) {
        for (const moduleId of pendingModuleIds.filter((moduleId) => outputs.has(moduleId))) {
          outputs.delete(moduleId);
          console.error(chalk.yellow(`WARN [${moduleId}] Its plan still holds changes, so none of it is committed`));
        }
      } else if (pendingModuleIds.length > 0) {
        throw new PendingModulesTransactionError(
          `Folders ${pendingModuleIds.map((moduleId) => `"${moduleId}"`).join(', ')} still hold changes, ` +
            'so their apply did not finish! Run "octo apply" again, or "octo commit --partial" to record what applied.',
          pendingModuleIds,
        );
      }

      // Without a lock id, the lock this app holds is the run's.
      const stateManagementService = await Container.getInstance().get(StateManagementService);
      const runLockId = lockId ?? (await stateManagementService.getAppLock());
      if (runLockId === undefined) {
        throw new AppLockError('App is not locked! Run "octo lock" first.', { reason: 'not-held' });
      }

      const { emptiedModuleIds, warnings } = await octo.commit(app, { lockId: runLockId, outputs, partial });
      for (const warning of warnings) {
        console.error(chalk.yellow(`WARN ${warning.moduleId ? `[${warning.moduleId}] ` : ''}${warning.message}`));
      }

      // Delete each emptied folder whose destroy applied, which the committed record no longer names.
      for (const moduleId of await terraformUtility.deleteDestroyedFolders(resolvedDir, emptiedModuleIds)) {
        console.error(`Deleted folder "${moduleId}", whose module left intent and whose destroy is committed.`);
      }

      // Release the lock once the run is recorded. A failed commit keeps it for the re-run.
      await stateManagementService.unlockApp(runLockId);

      // No verdict printed here - the listeners render the commit report on stderr, beside the
      // warnings above.
    });
  },
};
