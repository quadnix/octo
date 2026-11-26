import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { createEnv } from 'yeoman-environment';
import { StringUtility } from '../../utilities/string/string.utility.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * The flags of `octo create-module`.
 *
 * @group CLI/create-module
 */
export type CreateModuleCommandArguments = {
  /**
   * The module's name, in kebab-case, such as `checkout-server`. Required; alias `-n`.
   */
  name: string;

  /**
   * The package name of the library the module belongs to, such as `@shop`. Required.
   */
  package: string;

  /**
   * The project's root directory, `.` by default; alias `-p`.
   */
  path: string;

  /**
   * The type of model the module is for: `account`, `app`, `deployment`, `environment`, `execution`, `filesystem`,
   * `image`, `pipeline`, `region`, `server`, `service` or `subnet`. Required; alias `-t`.
   */
  type: string;
};

/**
 * `octo create-module` writes a module and its input schema under `src/modules/<type>/<name>/`, with the docblocks
 * [Documenting a Module](/docs/building-modules/documenting-a-module) teaches left as `Fix me` placeholders, and
 * exports both from `src/index.ts`, so the definition file can name the module and an agent can read its inputs. Run
 * it in a project to start a module of your own; the model and its action are a separate command, `create-model`. It
 * reads no definition file.
 *
 * It refuses a name that is not kebab-case, a package name that is not valid, and a directory that already holds
 * files, and prints its progress and next steps on stderr.
 *
 * @example
 * ```bash
 * npx octo create-module -n checkout-server -t server --package @shop
 * ```
 *
 * @group CLI/create-module
 */
export const createModuleCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('name', {
        alias: 'n',
        demandOption: true,
        description: 'Name of the module to create. Should be in kebab-case (e.g., my-awesome-region).',
        type: 'string',
      })
      .option('type', {
        alias: 't',
        choices: StringUtility.AVAILABLE_MODEL_TYPES,
        demandOption: true,
        description: 'Type of model this module is for.',
        type: 'string',
      })
      .option('package', {
        demandOption: true,
        description: 'Package name for the module.',
        type: 'string',
      })
      .option('path', {
        alias: 'p',
        default: '.',
        description: 'Root directory path of the project.',
        type: 'string',
      });
  },
  command: 'create-module',
  describe: 'Create a new Octo module.',
  handler: async (argv: ArgumentsCamelCase<CreateModuleCommandArguments>): Promise<void> => {
    const { name, package: packageName, path, type } = argv;

    // Validate module name format (should be kebab-case)
    if (!StringUtility.isKebabCase(name)) {
      console.error(chalk.red('Module name must be in kebab-case format (e.g., my-awesome-region)!'));
      process.exit(1);
    }

    // Rejected here rather than at registration: the decorator runs this same check, but only once
    // the generated code is loaded, long after the files are on disk.
    if (!StringUtility.isValidPackageName(packageName)) {
      console.error(chalk.red(`Invalid package name "${packageName}"! Expected e.g. @octo or my-package.`));
      process.exit(1);
    }

    console.error(chalk.blue(`Creating module "${name}" of type "${type}"...`));

    const env = createEnv();
    env.register(resolve(__dirname, 'generator-octo-module-template/generators/app/index.js'), {
      namespace: 'generator-octo-module-template:app',
    });

    try {
      await env.run(['generator-octo-module-template:app', name, type, packageName, path], {
        skipCache: true,
        skipInstall: true,
      });

      console.error(chalk.green(`Successfully created module!`));
    } catch (error) {
      console.error(chalk.red(`Failed to create module! ${error.message}`));
      process.exit(1);
    }
  },
};
