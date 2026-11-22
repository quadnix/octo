import { Container, StateManagementService } from '@quadnix/octo';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * `octo check-rules` checks the rules file against the graph `generate` would write, writing nothing, and prints
 * what each rule found as JSON on stdout. Run it while writing or changing a rule, to see what the rule selects and
 * which exceptions are stale or name nothing; it takes no flags and needs no lock.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names, and the rules file its
 * `rules` key names, else `rules.yaml` beside it. A rule that does not hold does not fail it; a missing rules file, or
 * a rule that cannot load or be evaluated, such as one reading a misspelled nested field, does.
 * [Writing Rules](/docs/using-octo/writing-rules) covers the rules file.
 *
 * @example
 * ```bash
 * npx octo check-rules
 * ```
 *
 * @group CLI/check-rules
 */
export const checkRulesCommand = {
  command: 'check-rules',
  describe: 'Check the rules file against the current graph, writing nothing.',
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
