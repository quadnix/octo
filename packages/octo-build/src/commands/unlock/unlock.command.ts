import { Container, StateManagementService } from '@quadnix/octo';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo unlock`.
 *
 * @group CLI/unlock
 */
export type UnlockCommandArguments = {
  /**
   * The lock ID to release, as `octo lock` printed it. Required.
   */
  lockId: string;
};

/**
 * `octo unlock` finishes a run as it stands and releases its app lock. A successful `commit` releases its own lock,
 * so run this for a run that will not reach one: a run that never applied, or one somebody finished by hand.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names, for its state provider.
 * Like `commit`, it seals the run into `archives/<commitId>/`: a copy of the state, and the journal moved beside it.
 * With a remote state provider, unlocking makes what the run wrote the newest state, which the next `generate` plans
 * against. Nothing goes to stdout; it says on stderr whether the app was unlocked or already was.
 *
 * @example
 * ```bash
 * npm run octo:unlock -- --lockId "$LOCK_ID"
 * ```
 *
 * @group CLI/unlock
 */
export const unlockCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs.option('lockId', {
      demandOption: true,
      description: 'The lock ID to release, as printed by `octo lock`.',
      type: 'string',
    });
  },
  command: 'unlock',
  describe: 'Finish a run as it stands, releasing its app state lock.',
  handler: async (argv: ArgumentsCamelCase<UnlockCommandArguments>): Promise<void> => {
    const { lockId } = argv;

    await OctoUtility.runCommand('unlock', async () => {
      await OctoUtility.bootStateProvider();
      const stateManagementService = await Container.getInstance().get(StateManagementService);

      if (!(await stateManagementService.getAppLock())) {
        console.error(chalk.green('App is already unlocked.'));
        return;
      }

      await stateManagementService.unlockApp(lockId);
      console.error(chalk.green(`App was unlocked, releasing lock ID "${lockId}".`));
    });
  },
};
