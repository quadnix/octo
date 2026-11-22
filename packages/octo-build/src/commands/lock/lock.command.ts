import { AppLockError, Container, StateManagementService } from '@quadnix/octo';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo lock`.
 *
 * @group CLI/lock
 */
export type LockCommandArguments = {
  /**
   * Resumes the run holding this lock ID instead of taking a new lock. Stop that run's process first: its lock is
   * still good, so a process that wakes up keeps writing into the same state.
   */
  lockId?: string;
};

/**
 * `octo lock` takes the app lock and prints its ID. Octo's state has one writer at a time, and the lock enforces it:
 * `apply` and `commit` both require it, while `generate` and `validate` write no shared state and need none. Run it
 * after `validate` and before `apply`; the `commit` that ends the run releases it.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names, for its state provider.
 * The lock ID is the only thing on stdout, so a shell can capture it: `LOCK_ID=$(octo lock)`; everything else goes
 * to stderr.
 *
 * It fails when a lock is already held, naming the ID that holds it, before anything reads state or plans, so a
 * second runner stops at once. With `RemoteStateProvider` it also fails when another run finished after this
 * `generate`, so there `generate` comes first. It also fails while the state directory holds journal files a
 * released lock could not archive, naming them.
 *
 * A lock never times out: an expiring one would let a second apply start while the first might still be running, and
 * from outside nobody can tell whether a dead run applied nothing, everything, or half of it. A run that died is
 * finished rather than released: stop its process if it is still there, resume it with `--lockId` and the ID the
 * error named, then generate, apply and commit as usual. With a remote state provider, the run can be resumed from
 * any machine, by the account that took the lock or by an organization administrator, and resuming reads everything
 * the dead run had written. [Recovering a Failed Run](/docs/using-octo/recovering-a-failed-run#the-run-died) covers
 * what to check before the apply.
 *
 * @example
 * ```bash
 * npm run octo:lock
 * npm run octo:lock -- --lockId "$HELD_LOCK_ID"
 * ```
 *
 * @group CLI/lock
 */
export const lockCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs.option('lockId', {
      demandOption: false,
      description: 'Resume the run holding this lock ID instead of taking a new lock.',
      type: 'string',
    });
  },
  command: 'lock',
  describe: 'Take the app state lock, printing its ID. Required before apply and commit.',
  handler: async (argv: ArgumentsCamelCase<LockCommandArguments>): Promise<void> => {
    await OctoUtility.runCommand(
      'lock',
      async () => {
        await OctoUtility.bootStateProvider();
        const stateManagementService = await Container.getInstance().get(StateManagementService);

        const { lockId } = await stateManagementService.lockApp(argv.lockId);

        console.error(chalk.green(argv.lockId ? 'App lock is resumed.' : 'App is locked.'));
        console.log(lockId);
      },
      // A held lock is either a run still working or one that died, which only its lock can finish.
      (error) =>
        error instanceof AppLockError && error.reason === 'held' && error.holder
          ? 'If the run holding it is still working, wait for it. If it died, finish it with its lock: run ' +
            `"octo lock --lockId ${error.holder.lockId}", then generate, apply and commit with that lock ID.`
          : undefined,
    );
  },
};
