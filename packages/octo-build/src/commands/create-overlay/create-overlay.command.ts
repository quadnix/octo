import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { createEnv } from 'yeoman-environment';
import { StringUtility } from '../../utilities/string/string.utility.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * The flags of `octo create-overlay`.
 *
 * @group CLI/create-overlay
 */
export type CreateOverlayCommandArguments = {
  /**
   * The name of the module the overlay is written inside, in kebab-case. Required; alias `-n`.
   */
  name: string;

  /**
   * The overlay's own name, in kebab-case. Required.
   */
  overlay: string;

  /**
   * The package name of the library the overlay belongs to, such as `@shop`. Required.
   */
  package: string;

  /**
   * The project's root directory, `.` by default; alias `-p`.
   */
  path: string;

  /**
   * The type of model the overlay is for: `account`, `app`, `deployment`, `environment`, `execution`, `filesystem`,
   * `image`, `pipeline`, `region`, `server`, `service` or `subnet`. Required; alias `-t`.
   */
  type: string;
};

/**
 * `octo create-overlay` writes an overlay, its schema and its add action under
 * `src/modules/<type>/<name>/overlays/<name>-<overlay>/`, inside an existing module, and imports it from
 * `src/index.ts` so its decorators register it. Run it when a module needs an overlay. It reads no definition file.
 *
 * It refuses a module or overlay name that is not kebab-case, a package name that is not valid, and a directory that
 * already holds files, and prints its progress and next steps on stderr.
 *
 * @group CLI/create-overlay
 */
export const createOverlayCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('name', {
        alias: 'n',
        demandOption: true,
        description: 'Name of the module the overlay is written inside, in kebab-case.',
        type: 'string',
      })
      .option('type', {
        alias: 't',
        choices: StringUtility.AVAILABLE_MODEL_TYPES,
        demandOption: true,
        description: 'Type of model this overlay is for.',
        type: 'string',
      })
      .option('package', {
        demandOption: true,
        description: 'Package name for the overlay.',
        type: 'string',
      })
      .option('overlay', {
        demandOption: true,
        description: "The overlay's own name, in kebab-case (e.g., my-awesome-overlay).",
        type: 'string',
      })
      .option('path', {
        alias: 'p',
        default: '.',
        description: 'Root directory path of the project.',
        type: 'string',
      });
  },
  command: 'create-overlay',
  describe: 'Create a new Octo overlay.',
  handler: async (argv: ArgumentsCamelCase<CreateOverlayCommandArguments>): Promise<void> => {
    const { name, overlay, package: packageName, path, type } = argv;

    // Validate module and overlay name format (should be kebab-case)
    if (!StringUtility.isKebabCase(name) || !StringUtility.isKebabCase(overlay)) {
      console.error(chalk.red('Module/Overlay name must be in kebab-case format (e.g., my-awesome-region)!'));
      process.exit(1);
    }

    // Rejected here rather than at registration: the decorator runs this same check, but only once
    // the generated code is loaded, long after the files are on disk.
    if (!StringUtility.isValidPackageName(packageName)) {
      console.error(chalk.red(`Invalid package name "${packageName}"! Expected e.g. @octo or my-package.`));
      process.exit(1);
    }

    console.error(chalk.blue(`Creating overlay for module "${name}" of type "${type}"...`));

    const env = createEnv();
    env.register(resolve(__dirname, 'generator-octo-overlay-template/generators/app/index.js'), {
      namespace: 'generator-octo-overlay-template:app',
    });

    try {
      await env.run(['generator-octo-overlay-template:app', name, type, packageName, overlay, path], {
        skipCache: true,
        skipInstall: true,
      });

      console.error(chalk.green(`Successfully created overlay!`));
    } catch (error) {
      console.error(chalk.red(`Failed to create overlay! ${error.message}`));
      process.exit(1);
    }
  },
};
