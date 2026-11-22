import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { RemoteStateProvider } from '@quadnix/octo';
import type { Environment } from '@quadnix/octo-backend-state-management-service-sdk';
import { YamlDefinitionUtility } from '@quadnix/octo-build/definition';

/**
 * Where an octo project keeps its state, as its definition file says, read and resolved by the CLI's own definition
 * reader.
 */
export type ProjectStateProvider =
  | { statePath: string; type: 'LocalStateProvider' }
  | {
      appId: string;
      environment: Environment;
      organizationId: string;
      /**
       * The environment variable the CLI reads the session from, such as `OCTO_ENV_OCTO_SESSION`. Absent when the
       * session is written into the definition itself.
       */
      sessionEnvironmentVariable?: string;
      statePath: string;
      type: 'RemoteStateProvider';
    }
  | { type: 'TestStateProvider' };

/**
 * Reads what an agent needs to know about an octo project without running octo: its definition file,
 * its state provider, its rules, and the `@quadnix` packages it has installed.
 */
export class ProjectUtility {
  /**
   * The definition file of the project, as the CLI run there finds it, or `undefined` when it does not exist.
   */
  static findDefinitionFile(projectDirectory: string): string | undefined {
    const path = YamlDefinitionUtility.resolveDefinitionFilePath(projectDirectory);
    return existsSync(path) ? path : undefined;
  }

  /**
   * Every `@quadnix` package the project resolves, by the nearest `node_modules` holding it, with the programs its
   * manifest's `bin` names, by name.
   */
  static async findInstalledPackages(
    projectDirectory: string,
  ): Promise<{ bin: { [name: string]: string }; directory: string; name: string; version: string }[]> {
    const packages = new Map<string, Awaited<ReturnType<typeof ProjectUtility.findInstalledPackages>>[number]>();

    // Walk up from the project, so a package hoisted to a workspace root is found too.
    let directory = resolve(projectDirectory);
    while (true) {
      const scopeDirectory = join(directory, 'node_modules', '@quadnix');
      for (const entry of existsSync(scopeDirectory) ? await readdir(scopeDirectory) : []) {
        const packageDirectory = join(scopeDirectory, entry);
        const manifestPath = join(packageDirectory, 'package.json');
        if (packages.has(`@quadnix/${entry}`) || !existsSync(manifestPath)) {
          continue;
        }
        const { bin = {}, name, version } = JSON.parse(await readFile(manifestPath, 'utf8'));
        packages.set(name, { bin, directory: packageDirectory, name, version });
      }

      if (dirname(directory) === directory) {
        break;
      }
      directory = dirname(directory);
    }

    return [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The rules of the project's rules file, as written, found and checked as the CLI finds and checks them:
   * the file the definition's `rules` names, else `rules.yaml` beside it. `undefined` when the project has no
   * definition file, or no rules file and its definition names none.
   *
   * @throws When the definition file or the rules file is not one the CLI reads, with the CLI's own message.
   */
  static readRules(projectDirectory: string): ReturnType<YamlDefinitionUtility['resolveRules']> {
    const definitionFile = this.findDefinitionFile(projectDirectory);
    return definitionFile ? new YamlDefinitionUtility(definitionFile).resolveRules() : undefined;
  }

  /**
   * The project's state provider, or `undefined` when it has no definition file.
   *
   * @throws When the definition file is not one the CLI reads, with the CLI's own message.
   */
  static async readStateProvider(projectDirectory: string): Promise<ProjectStateProvider | undefined> {
    const definitionFile = this.findDefinitionFile(projectDirectory);
    if (!definitionFile) {
      return undefined;
    }

    const definition = new YamlDefinitionUtility(definitionFile);
    const stateProvider = definition.readStateProvider();
    if (stateProvider.type !== 'RemoteStateProvider') {
      return stateProvider;
    }
    return {
      appId: definition.resolveEnvironmentValue<string>(stateProvider.appId),
      environment: stateProvider.environment ?? RemoteStateProvider.DEFAULT_ENVIRONMENT,
      organizationId: definition.resolveEnvironmentValue<string>(stateProvider.organizationId),
      sessionEnvironmentVariable: YamlDefinitionUtility.environmentVariableOf(stateProvider.sessionId),
      statePath: stateProvider.statePath,
      type: 'RemoteStateProvider',
    };
  }
}
