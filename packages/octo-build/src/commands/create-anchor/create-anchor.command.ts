import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { createEnv } from 'yeoman-environment';
import { StringUtility } from '../../utilities/string/string.utility.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * The flags of `octo create-anchor`.
 *
 * @group CLI/create-anchor
 */
export type CreateAnchorCommandArguments = {
  /**
   * The directory under `src/anchors/` to group the anchor in. Required.
   */
  family: string;

  /**
   * The anchor's name, in kebab-case. Required; alias `-n`.
   */
  name: string;

  /**
   * The package name of the library the anchor belongs to, such as `@shop`. Required.
   */
  package: string;

  /**
   * The project's root directory, `.` by default; alias `-p`.
   */
  path: string;

  /**
   * The type of model the anchor attaches to: `account`, `app`, `deployment`, `environment`, `execution`, `filesystem`,
   * `image`, `pipeline`, `region`, `server`, `service` or `subnet`, or `overlay`. Required; alias `-t`.
   */
  type: string;
};

/**
 * `octo create-anchor` writes an anchor and its schema under `src/anchors/<family>/`, and imports it from
 * `src/index.ts` so its decorators register it. Run it when a model or overlay needs an anchor. It reads no
 * definition file.
 *
 * It refuses a name that is not kebab-case, a package name that is not valid, and an anchor of that name already in
 * the family, and prints its progress and next steps on stderr.
 *
 * @group CLI/create-anchor
 */
export const createAnchorCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('name', {
        alias: 'n',
        demandOption: true,
        description: 'Name of the anchor to create. Should be in kebab-case (e.g., my-awesome-thing).',
        type: 'string',
      })
      .option('family', {
        demandOption: true,
        description: 'Name of the anchor family. The anchor will be created under this directory.',
        type: 'string',
      })
      .option('type', {
        alias: 't',
        choices: [...StringUtility.AVAILABLE_MODEL_TYPES, 'overlay'],
        demandOption: true,
        description: 'Type of model this anchor is for.',
        type: 'string',
      })
      .option('package', {
        demandOption: true,
        description: 'Package name for the anchor.',
        type: 'string',
      })
      .option('path', {
        alias: 'p',
        default: '.',
        description: 'Root directory path of the project.',
        type: 'string',
      });
  },
  command: 'create-anchor',
  describe: 'Create a new Octo anchor.',
  handler: async (argv: ArgumentsCamelCase<CreateAnchorCommandArguments>): Promise<void> => {
    const { family, name, package: packageName, path, type } = argv;

    // Validate anchor name format (should be kebab-case)
    if (!StringUtility.isKebabCase(name)) {
      console.error(chalk.red('Anchor name must be in kebab-case format (e.g., my-awesome-thing)!'));
      process.exit(1);
    }

    // Rejected here rather than at registration: the decorator runs this same check, but only once
    // the generated code is loaded, long after the files are on disk.
    if (!StringUtility.isValidPackageName(packageName)) {
      console.error(chalk.red(`Invalid package name "${packageName}"! Expected e.g. @octo or my-package.`));
      process.exit(1);
    }

    console.error(chalk.blue(`Creating anchor "${name}" with parent "${type}"...`));

    const env = createEnv();
    env.register(resolve(__dirname, 'generator-octo-anchor-template/generators/app/index.js'), {
      namespace: 'generator-octo-anchor-template:app',
    });

    try {
      await env.run(['generator-octo-anchor-template:app', name, family, type, packageName, path], {
        skipCache: true,
        skipInstall: true,
      });

      console.error(chalk.green(`Successfully created anchor!`));
    } catch (error) {
      console.error(chalk.red(`Failed to create anchor! ${error.message}`));
      process.exit(1);
    }
  },
};
