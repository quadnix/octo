import { CommandArgumentError } from '@quadnix/octo';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo run-action`.
 *
 * @group CLI/run-action
 */
export type RunActionCommandArguments = {
  /**
   * A parent's response value, as `<parentResourceId>.<responseKey>=<value>`. Repeat the flag for each; none by
   * default.
   */
  input?: string[];

  /**
   * The ID of the resource whose action to run. Required.
   */
  resourceId: string;
};

/**
 * `octo run-action` runs one resource action for an external resource and prints the action's JSON result on
 * stdout, and nothing else there. Terraform runs it mid-apply through a generated provisioner; it is not a step you
 * run yourself.
 * [Create an External Resource](/docs/building-modules/create-an-external-resource) covers external resources.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names, and composes its modules.
 * Octo's own listeners write to stderr for this command. What the action produced is recorded against the resource as
 * soon as it succeeds, and `octo commit` folds that record into the resource graph and clears it, so running it
 * twice for the same change does the work once.
 *
 * @group CLI/run-action
 */
export const runActionCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('resourceId', {
        demandOption: true,
        description: 'The id of the resource whose action should run.',
        type: 'string',
      })
      .option('input', {
        array: true,
        default: [],
        description: 'Parent response input, as <parentResourceId>.<responseKey>=<value>. Repeatable.',
        type: 'string',
      });
  },
  command: 'run-action',
  describe: 'Run a single resource action. Invoked by Terraform mid-apply for an external resource.',
  handler: async (argv: ArgumentsCamelCase<RunActionCommandArguments>): Promise<void> => {
    const { input, resourceId } = argv;

    await OctoUtility.runCommand('run-action', async () => {
      const inputs: Record<string, string> = {};
      for (const entry of input ?? []) {
        const separatorIndex = entry.indexOf('=');
        if (separatorIndex < 0) {
          throw new CommandArgumentError(
            `Invalid --input "${entry}"! Expected <parentResourceId>.<responseKey>=<value>.`,
            entry,
          );
        }
        inputs[entry.slice(0, separatorIndex)] = entry.slice(separatorIndex + 1);
      }

      const { app, octo } = await OctoUtility.bootOcto();

      const result = await octo.runAction(app, {
        inputs,
        resourceId,
      });

      // stdout carries ONLY the response JSON — terraform's `data "external"` consumes it.
      process.stdout.write(JSON.stringify(result.response));
    });
  },
};
