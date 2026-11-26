import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { createEnv } from 'yeoman-environment';
import { StringUtility } from '../../utilities/string/string.utility.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * The flags of `octo create-terraform-resource`.
 *
 * @group CLI/create-terraform-resource
 */
export type CreateTerraformResourceCommandArguments = {
  /**
   * The resource's name, in kebab-case. Required; alias `-n`.
   */
  name: string;

  /**
   * The package name of the library the resource belongs to, such as `@shop`. Required.
   */
  package: string;

  /**
   * The project's root directory, `.` by default; alias `-p`.
   */
  path: string;
};

/**
 * `octo create-terraform-resource` writes a resource whose lifecycle Terraform manages, with its schema, under
 * `src/resources/<name>/`, and imports it from `src/index.ts` so its decorators register it. Run it when a module
 * needs a resource Terraform can create. It reads no definition file.
 *
 * It refuses a name that is not kebab-case, a package name that is not valid, and a directory that already holds
 * files, and prints its progress and next steps on stderr.
 *
 * @group CLI/create-terraform-resource
 */
export const createTerraformResourceCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('name', {
        alias: 'n',
        demandOption: true,
        description: 'Name of the resource to create. Should be in kebab-case (e.g., my-awesome-resource).',
        type: 'string',
      })
      .option('package', {
        demandOption: true,
        description: 'Package name for the resource.',
        type: 'string',
      })
      .option('path', {
        alias: 'p',
        default: '.',
        description: 'Root directory path of the project.',
        type: 'string',
      });
  },
  command: 'create-terraform-resource',
  describe: 'Create a new Terraform-managed Octo resource.',
  handler: async (argv: ArgumentsCamelCase<CreateTerraformResourceCommandArguments>): Promise<void> => {
    const { name, package: packageName, path } = argv;

    // Validate resource name format (should be kebab-case)
    if (!StringUtility.isKebabCase(name)) {
      console.error(chalk.red('Resource name must be in kebab-case format (e.g., my-vpc)!'));
      process.exit(1);
    }

    // Rejected here rather than at registration: the decorator runs this same check, but only once
    // the generated resource is loaded, long after the files are on disk.
    if (!StringUtility.isValidPackageName(packageName)) {
      console.error(chalk.red(`Invalid package name "${packageName}"! Expected e.g. @octo or my-package.`));
      process.exit(1);
    }

    console.error(chalk.blue(`Creating terraform resource "${name}" with package "${packageName}"...`));

    const env = createEnv();
    env.register(resolve(__dirname, 'generator-octo-terraform-resource-template/generators/app/index.js'), {
      namespace: 'generator-octo-terraform-resource-template:app',
    });

    try {
      await env.run(['generator-octo-terraform-resource-template:app', name, packageName, path], {
        skipCache: true,
        skipInstall: true,
      });

      console.error(chalk.green(`Successfully created terraform resource!`));
    } catch (error) {
      console.error(chalk.red(`Failed to create terraform resource! ${error.message}`));
      process.exit(1);
    }
  },
};
