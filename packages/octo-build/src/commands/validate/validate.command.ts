import { resolve } from 'path';
import { Container, TerraformUtility, ValidateFailedTransactionError } from '@quadnix/octo';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { OctoUtility } from '../../utilities/octo/octo.utility.js';

/**
 * The flags of `octo validate`.
 *
 * @group CLI/validate
 */
export type ValidateCommandArguments = {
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
   * The generated directory to plan, `.octo-tf` by default.
   */
  terragruntDir: string;

  /**
   * A time limit for each Terragrunt command, in milliseconds, 60 minutes by default.
   */
  timeoutInMs?: number;
};

/**
 * `octo validate`, step 2 of a run: it plans every generated folder with Terraform and reports the plans against
 * Octo's own diff, separating what changes because of the intent from drift nothing in the intent explains. Run it
 * after `generate` and before `apply`, to read what an apply would do; it needs no lock and creates nothing.
 *
 * It reads the definition file, `octo.yaml` or the file `OCTO_DEFINITION_FILE_PATH` names, and needs credentials
 * that have not ended. Planning a folder holding an external resource runs `octo get-response` for it, which
 * reads Octo state and calls nothing; `validate` puts the `octo` binary on the `PATH` for that.
 *
 * Nothing goes to stdout; the report goes to stderr through the definition's listeners. It exits non-zero only when
 * a folder could not be planned: drift and destructive changes are findings, not failures.
 * [Reading a Validate Report](/docs/using-octo/reading-a-validate-report) covers what a report contains.
 *
 * @example
 * ```bash
 * npm run octo:validate
 * ```
 *
 * @group CLI/validate
 */
export const validateCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('terragruntDir', {
        default: OctoUtility.DEFAULT_TERRAGRUNT_DIR,
        description: 'The generated Terragrunt directory to plan and validate.',
        type: 'string',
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
  command: 'validate',
  describe: "Step 2: validate the generated Terraform plans against Octo's resource diff.",
  handler: async (argv: ArgumentsCamelCase<ValidateCommandArguments>): Promise<void> => {
    const { terraformBinary, terragruntBinary, terragruntDir, timeoutInMs } = argv;
    const resolvedDir = resolve(process.cwd(), terragruntDir);

    await OctoUtility.runCommand('validate', async () => {
      // A plan reads every `data "external"`, and each one shells back out to `octo get-response`.
      OctoUtility.prepareCallbackEnvironment();

      const { app, octo } = await OctoUtility.bootOcto();
      await octo.assertCredentials();

      const terraformUtility = await Container.getInstance().get<TerraformUtility, any>(TerraformUtility, {
        args: [{ terraformBinary, terragruntBinary, timeoutInMs }, true],
      });

      // A folder whose plan cannot be read is carried as an error rather than aborting the run. Octo
      // reports the failure for a folder holding a module it tracks, and ignores one it does not know.
      const planResult = await terraformUtility.plan(resolvedDir, { json: true });

      // The report itself is rendered by whichever listeners the definition registers — none of
      // them, and this command prints only its verdict. What survives here is the exit code, which
      // is the CLI's own job and not a listener's.
      const report = await octo.validate(app, planResult);

      // Only being unable to read a folder is unsuccessful. Drift and unexplained changes are
      // findings to act on, not exit codes.
      //
      // The verdict itself is not printed here - the listeners render the report, drift included,
      // on stderr. What is left is the exit code, which is the CLI's own job, and the failure line on
      // stderr.
      if (report.failures.length > 0) {
        throw new ValidateFailedTransactionError(
          'Validation could not complete!',
          report.failures.flatMap((failure) => (failure.moduleId ? [failure.moduleId] : [])),
        );
      }
    });
  },
};
