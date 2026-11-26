import { Container, ResponseNotFoundTransactionError, StateManagementService } from '@quadnix/octo';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo get-response`.
 *
 * @group CLI/get-response
 */
export type GetResponseCommandArguments = {
  /**
   * The ID of the resource whose response to print. Required.
   */
  resourceId: string;
};

/**
 * `octo get-response` prints one resource's recorded response as JSON on stdout, and nothing else there. Terraform
 * runs it as a `data "external"` for an external resource, on every plan and every apply of the folder that resource
 * sits in; it is not a step you run yourself.
 * [Create an External Resource](/docs/building-modules/create-an-external-resource) covers external resources.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names, for its state provider,
 * and Octo state and nothing else: no modules are composed and nothing is called, which is what makes it safe during
 * a plan. The response comes from what `octo run-action` recorded while the commit has not folded it in yet, and
 * from the committed resource graph after that. A resource that has neither is an error, and the plan or apply that
 * asked for it fails with that error.
 *
 * @group CLI/get-response
 */
export const getResponseCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs.option('resourceId', {
      demandOption: true,
      description: 'The id of the resource whose response should be printed.',
      type: 'string',
    });
  },
  command: 'get-response',
  describe: "Print a resource's recorded response. Invoked by Terraform for an external resource.",
  handler: async (argv: ArgumentsCamelCase<GetResponseCommandArguments>): Promise<void> => {
    const { resourceId } = argv;

    try {
      await OctoUtility.bootStateProvider();
      const stateManagementService = await Container.getInstance().get(StateManagementService);

      const response = await stateManagementService.getResourceResponse(resourceId);
      if (!response) {
        throw new ResponseNotFoundTransactionError(
          `No response recorded for resource "${resourceId}"! ` +
            'Octo records one when the resource is applied, and commits it with the rest of the run.',
          resourceId,
        );
      }

      // stdout carries ONLY the response JSON - terraform's `data "external"` consumes it.
      process.stdout.write(JSON.stringify(response));
    } catch (error) {
      OctoUtility.reportError(error);
      process.exit(1);
    }
  },
};
