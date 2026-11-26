import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { createEnv } from 'yeoman-environment';
import { StringUtility } from '../../utilities/string/string.utility.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * The flags of `octo create-model`.
 *
 * @group CLI/create-model
 */
export type CreateModelCommandArguments = {
  /**
   * The name of the module the model belongs to, in kebab-case. Required; alias `-n`.
   */
  name: string;

  /**
   * The package name of the library the model belongs to, such as `@shop`. Required.
   */
  package: string;

  /**
   * The project's root directory, `.` by default; alias `-p`.
   */
  path: string;

  /**
   * The base model the model extends: `account`, `app`, `deployment`, `environment`, `execution`, `filesystem`,
   * `image`, `pipeline`, `region`, `server`, `service` or `subnet`. Required; alias `-t`.
   */
  type: string;
};

/**
 * `octo create-model` writes a model, its schema and its add action under
 * `src/modules/<type>/<name>/models/<type>/`, inside an existing module, and imports it from `src/index.ts` so its
 * decorators register it. Run it after `create-module`, when the module needs a model of its own. It reads no
 * definition file.
 *
 * It refuses a name that is not kebab-case, a package name that is not valid, and a directory that already holds
 * files, and prints its progress and next steps on stderr.
 *
 * @example
 * ```bash
 * npx octo create-model -n checkout-server -t server --package @shop
 * ```
 *
 * @group CLI/create-model
 */
export const createModelCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('name', {
        alias: 'n',
        demandOption: true,
        description: 'Name of the module the model is created in, in kebab-case.',
        type: 'string',
      })
      .option('type', {
        alias: 't',
        choices: StringUtility.AVAILABLE_MODEL_TYPES,
        demandOption: true,
        description: 'Type of model this custom model is extending.',
        type: 'string',
      })
      .option('package', {
        demandOption: true,
        description: 'Package name for the model.',
        type: 'string',
      })
      .option('path', {
        alias: 'p',
        default: '.',
        description: 'Root directory path of the project.',
        type: 'string',
      });
  },
  command: 'create-model',
  describe: 'Create a new Octo model.',
  handler: async (argv: ArgumentsCamelCase<CreateModelCommandArguments>): Promise<void> => {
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

    console.error(chalk.blue(`Creating model for module "${name}" of type "${type}"...`));

    const env = createEnv();
    env.register(resolve(__dirname, 'generator-octo-model-template/generators/app/index.js'), {
      namespace: 'generator-octo-model-template:app',
    });

    try {
      await env.run(['generator-octo-model-template:app', name, type, packageName, path], {
        skipCache: true,
        skipInstall: true,
      });

      console.error(chalk.green(`Successfully created model!`));
    } catch (error) {
      console.error(chalk.red(`Failed to create model! ${error.message}`));
      process.exit(1);
    }
  },
};
