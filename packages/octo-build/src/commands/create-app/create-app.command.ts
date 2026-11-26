import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import type { ArgumentsCamelCase, Argv } from 'yargs';
import { createEnv } from 'yeoman-environment';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * The flags of `octo create-app`.
 *
 * @group CLI/create-app
 */
export type CreateAppCommandArguments = {
  /**
   * The app's name, and the name of the directory created for it. Required; alias `-n`.
   */
  name: string;

  /**
   * The directory to create the app's directory in, `.` by default; alias `-p`.
   */
  path: string;
};

/**
 * `octo create-app` creates a project in a new directory named for the app, and runs `npm install` in it. The project
 * holds a `package.json`, its TypeScript and lint configs, and an `octo.yaml` with one account and one region, which
 * you extend with the modules your app needs. Run it once, through `npx @quadnix/octo-build`, to start a project; it
 * reads no definition file and needs no credentials. [Project Structure](/docs/getting-started/project-structure)
 * covers what it writes.
 *
 * It refuses a directory that already holds files, prints its progress and `Successfully created app!` on stderr, and
 * exits non-zero on a failure. Nothing goes to stdout.
 *
 * @example
 * ```bash
 * npx @quadnix/octo-build create-app -n shop
 * ```
 *
 * @group CLI/create-app
 */
export const createAppCommand = {
  builder: (yargs: Argv): Argv => {
    return yargs
      .option('name', {
        alias: 'n',
        demandOption: true,
        description: 'Name of the app, and of the directory created for it.',
        type: 'string',
      })
      .option('path', {
        alias: 'p',
        default: '.',
        description: 'Path to create the app.',
        type: 'string',
      });
  },
  command: 'create-app',
  describe: 'Create a new Octo app.',
  handler: async (argv: ArgumentsCamelCase<CreateAppCommandArguments>): Promise<void> => {
    const { name, path } = argv;

    console.error(chalk.blue(`Creating app "${name}"...`));

    // The environment's cwd is both what yeoman watches for a package.json change and where it runs
    // the package manager install. It defaults to `process.cwd()` - the directory the user invoked
    // from - so with the app written to a subdirectory the watch never fired, and the install was
    // skipped with "No change to package.json was detected". It also anchors the paths yeoman logs.
    const env = createEnv({ cwd: resolve(join(path, name)) });
    env.register(resolve(__dirname, 'generator-octo-app-template/generators/app/index.js'), {
      namespace: 'generator-octo-app-template:app',
    });

    try {
      await env.run(['generator-octo-app-template:app', name, path], {
        skipCache: true,
        skipInstall: false,
      });

      console.error(chalk.green(`Successfully created app!`));
    } catch (error) {
      console.error(chalk.red(`Failed to create app! ${error.message}`));
      process.exit(1);
    }
  },
};
