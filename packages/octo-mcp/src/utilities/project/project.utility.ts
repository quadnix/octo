import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { Environment } from '@quadnix/octo-backend-state-management-service-sdk';
import { load } from 'js-yaml';

/**
 * Where an octo project keeps its state, as its definition file says, with every `${env.KEY}` resolved
 * the way the CLI resolves it.
 */
export type ProjectStateProvider =
  | { statePath: string; type: 'LocalStateProvider' }
  | {
      appId: string;
      environment: Environment;
      organizationId: string;
      /**
       * The `env` key the definition reads the session from, which the CLI takes from `OCTO_ENV_<key>`.
       * Absent when the session is written into the definition itself.
       */
      sessionEnvironmentKey?: string;
      statePath: string;
      type: 'RemoteStateProvider';
    };

type Definition = {
  env?: { key: string; value: unknown }[];
  settings?: { stateProvider?: { [key: string]: unknown } };
};

/**
 * Reads what an agent needs to know about an octo project without running octo: its definition file,
 * its state provider, and the `@quadnix` packages it has installed.
 */
export class ProjectUtility {
  /**
   * The definition file the CLI reads when `OCTO_DEFINITION_FILE_PATH` names none.
   */
  static readonly DEFAULT_DEFINITION_FILE_PATH = 'octo.yaml';

  /**
   * The definition file of the project, as the CLI run there finds it: `OCTO_DEFINITION_FILE_PATH` from the
   * server's environment, else `octo.yaml`, against the project's directory. `undefined` when it does not exist.
   */
  static findDefinitionFile(projectDirectory: string): string | undefined {
    const path = resolve(projectDirectory, process.env.OCTO_DEFINITION_FILE_PATH || this.DEFAULT_DEFINITION_FILE_PATH);
    return existsSync(path) ? path : undefined;
  }

  /**
   * Every `@quadnix` package the project resolves, by the nearest `node_modules` holding it.
   */
  static async findInstalledPackages(
    projectDirectory: string,
  ): Promise<{ directory: string; name: string; version: string }[]> {
    const packages = new Map<string, { directory: string; name: string; version: string }>();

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
        const { name, version } = JSON.parse(await readFile(manifestPath, 'utf8'));
        packages.set(name, { directory: packageDirectory, name, version });
      }

      if (dirname(directory) === directory) {
        break;
      }
      directory = dirname(directory);
    }

    return [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The project's state provider, or `undefined` when it has no definition file.
   */
  static async readStateProvider(projectDirectory: string): Promise<ProjectStateProvider | undefined> {
    const definitionFile = this.findDefinitionFile(projectDirectory);
    if (!definitionFile) {
      return undefined;
    }
    const definition = (load(await readFile(definitionFile, 'utf8')) ?? {}) as Definition;
    const stateProvider = definition.settings?.stateProvider ?? {};
    const resolveValue = (value: unknown): string => this.resolveEnvironmentReferences(definition, value);
    const statePath = resolve(dirname(definitionFile), resolveValue(stateProvider.statePath ?? '.octo'));

    if (stateProvider.type !== 'RemoteStateProvider') {
      return { statePath, type: 'LocalStateProvider' };
    }
    return {
      appId: resolveValue(stateProvider.appId),
      environment: (stateProvider.environment as Environment | undefined) ?? 'production',
      organizationId: resolveValue(stateProvider.organizationId),
      sessionEnvironmentKey: String(stateProvider.sessionId ?? '').match(/^\$\{env\.([A-Za-z0-9_]+)}$/)?.[1],
      statePath,
      type: 'RemoteStateProvider',
    };
  }

  /**
   * A value with every `${env.KEY}` replaced by `OCTO_ENV_KEY` from the environment, or else by what the
   * definition's `env` block declares for the key.
   */
  private static resolveEnvironmentReferences(definition: Definition, value: unknown): string {
    return String(value ?? '').replaceAll(/\$\{env\.([A-Za-z0-9_]+)}/g, (_, key: string) =>
      String(process.env[`OCTO_ENV_${key}`] || (definition.env ?? []).find((entry) => entry.key === key)?.value || ''),
    );
  }
}
