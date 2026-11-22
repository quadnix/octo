import { Container, StateManagementService } from '@quadnix/octo';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * Checks the rules file against the graph as `generate` would compose it, writing nothing, and prints
 * what each rule found as JSON on stdout. A broken rule does not fail it; a rule that cannot load or be
 * evaluated, such as one reading a misspelled nested field, does.
 */
export const checkRulesCommand = {
  command: 'check-rules',
  describe: 'Check the rules file against the current graph, writing nothing, and print what each rule found.',
  handler: async (): Promise<void> => {
    await OctoUtility.runCommand('check-rules', async () => {
      await OctoUtility.bootStateProvider();
      await (await Container.getInstance().get(StateManagementService)).refreshState();

      const { app, octo } = await OctoUtility.bootOcto({ readImportsAsGenerated: false });
      OctoUtility.registerRules(octo, { required: true });

      console.log(JSON.stringify(await octo.checkRules(app), undefined, 2));
    });
  },
};
