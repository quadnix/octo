import { resolve } from 'path';
import { Container, StateManagementService } from '@quadnix/octo';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo generate`.
 *
 * @group CLI/generate
 */
export type GenerateCommandArguments = {
  /**
   * The directory to write the module folders into, `.octo-tf` by default; alias `-o`. Folders are overwritten in
   * place, never wiped, and a module deleted from intent leaves an emptied folder, so a later apply destroys its
   * resources.
   */
  outputDir: string;
};

/**
 * `octo generate`, step 1 of a run: it writes the Terragrunt module folders for the infrastructure the definition
 * file describes, and saves the model state. Run it first, after every change to the definition file or to a module;
 * it needs no lock and no credentials, and changes nothing in the cloud.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names. With a rules file, it
 * first checks the graph against it, and refuses a graph a rule does not hold for before writing anything. With
 * `RemoteStateProvider`, it first brings the state directory up to the newest state a finished run left in the
 * backend. [Writing Rules](/docs/using-octo/writing-rules) covers rules, and
 * [State Providers](/docs/techniques/state-providers#remote-state) the remote state.
 *
 * Nothing goes to stdout; what the listeners report goes to stderr, and a successful generate prints nothing else.
 *
 * @example
 * ```bash
 * npm run octo:generate
 * ```
 *
 * @group CLI/generate
 */
export const generateCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs.option('outputDir', {
      alias: 'o',
      default: OctoUtility.DEFAULT_TERRAGRUNT_DIR,
      description: 'Directory to write the generated Terragrunt module folders into.',
      type: 'string',
    });
  },
  command: 'generate',
  describe: 'Step 1: generate Terragrunt module folders representing the full desired infrastructure.',
  handler: async (argv: ArgumentsCamelCase<GenerateCommandArguments>): Promise<void> => {
    const { outputDir } = argv;

    await OctoUtility.runCommand('generate', async () => {
      await OctoUtility.bootStateProvider();
      await (await Container.getInstance().get(StateManagementService)).refreshState();

      const { app, octo } = await OctoUtility.bootOcto({ readImportsAsGenerated: false });
      OctoUtility.registerRules(octo);

      const resolvedOutputDir = resolve(process.cwd(), outputDir);
      await octo.generate(app, { outputDir: resolvedOutputDir });

      // Nothing is printed here. The listeners report what was written and that the mode finished,
      // on stderr, and failures reach stderr via `reportError`. Generate has no output of its own, so
      // stdout stays empty.
    });
  },
};
