import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { RemoteStateProvider } from '@quadnix/octo';
import type { Environment } from '@quadnix/octo-backend-state-management-service-sdk';
import { YamlDefinitionService } from '@quadnix/octo-build/definition';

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
 * The fields of a package's `package.json` read here.
 */
type PackageManifest = {
  bin?: { [name: string]: string };
  dependencies?: { [name: string]: string };
  devDependencies?: { [name: string]: string };
  name: string;
  optionalDependencies?: { [name: string]: string };
  peerDependencies?: { [name: string]: string };
  version: string;
};

/**
 * Reads what an agent needs to know about an octo project without running octo: its definition file,
 * its state provider, its rules, the packages it depends on, and the packages it has installed.
 */
export class ProjectUtility {
  /**
   * The definition file of the project, as the CLI run there finds it, or `undefined` when it does not exist.
   */
  static findDefinitionFile(projectDirectory: string): string | undefined {
    const path = YamlDefinitionService.resolveDefinitionFilePath(projectDirectory);
    return existsSync(path) ? path : undefined;
  }

  /**
   * Every `@quadnix` package the project resolves, by the nearest `node_modules` holding it, with the programs its
   * manifest's `bin` names, by name.
   */
  static async findInstalledPackages(
    projectDirectory: string,
  ): Promise<{ bin: { [name: string]: string }; directory: string; name: string; version: string }[]> {
    const packages = await this.readInstalledManifests(projectDirectory, '@quadnix');
    return packages.map(({ directory, manifest: { bin = {}, name, version } }) => ({ bin, directory, name, version }));
  }

  /**
   * Every package the project resolves whose manifest depends on `packageName`, in `dependencies` or
   * `peerDependencies`, by the nearest `node_modules` holding it, by name.
   */
  static async findPackagesDependingOn(
    projectDirectory: string,
    packageName: string,
  ): Promise<{ directory: string; name: string; version: string }[]> {
    const packages = await this.readInstalledManifests(projectDirectory);
    return packages
      .filter(({ manifest }) => !!(manifest.dependencies?.[packageName] ?? manifest.peerDependencies?.[packageName]))
      .map(({ directory, manifest: { name, version } }) => ({ directory, name, version }));
  }

  /**
   * The name of every package the project's own `package.json` depends on, in any of its dependency fields; none
   * when the project has no `package.json`.
   */
  static async readDependencyNames(projectDirectory: string): Promise<string[]> {
    const manifestPath = join(projectDirectory, 'package.json');
    if (!existsSync(manifestPath)) {
      return [];
    }

    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as PackageManifest;
    const fields = [
      manifest.dependencies,
      manifest.devDependencies,
      manifest.optionalDependencies,
      manifest.peerDependencies,
    ];
    return [...new Set(fields.flatMap((field) => Object.keys(field ?? {})))].sort();
  }

  /**
   * The version range the project's own `package.json` lists `packageName` at, in any of its dependency fields;
   * `undefined` when it does not list it.
   */
  static async readDependencyRange(projectDirectory: string, packageName: string): Promise<string | undefined> {
    const manifestPath = join(projectDirectory, 'package.json');
    if (!existsSync(manifestPath)) {
      return undefined;
    }

    const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as PackageManifest;
    return [manifest.dependencies, manifest.devDependencies, manifest.optionalDependencies, manifest.peerDependencies]
      .map((field) => field?.[packageName])
      .find((range) => !!range);
  }

  /**
   * The rules of the project's rules file, as written, found and checked as the CLI finds and checks them:
   * the file the definition's `rules` names, else `rules.yaml` beside it. `undefined` when the project has no
   * definition file, or no rules file and its definition names none.
   *
   * @throws When the definition file or the rules file is not one the CLI reads, with the CLI's own message.
   */
  static readRules(projectDirectory: string): ReturnType<YamlDefinitionService['resolveRules']> {
    const definitionFile = this.findDefinitionFile(projectDirectory);
    return definitionFile ? new YamlDefinitionService(definitionFile).resolveRules() : undefined;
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

    const definition = new YamlDefinitionService(definitionFile);
    const stateProvider = definition.readStateProvider();
    if (stateProvider.type !== 'RemoteStateProvider') {
      return stateProvider;
    }
    return {
      appId: definition.resolveEnvironmentValue<string>(stateProvider.appId),
      environment: stateProvider.environment ?? RemoteStateProvider.DEFAULT_ENVIRONMENT,
      organizationId: definition.resolveEnvironmentValue<string>(stateProvider.organizationId),
      sessionEnvironmentVariable: YamlDefinitionService.environmentVariableOf(stateProvider.sessionId),
      statePath: stateProvider.statePath,
      type: 'RemoteStateProvider',
    };
  }

  /**
   * The folder of each package in a `node_modules`, or only of those in `scope`: `name` and `@scope/name`.
   */
  private static async listPackageDirectories(nodeModulesDirectory: string, scope?: string): Promise<string[]> {
    const list = async (directory: string): Promise<string[]> =>
      existsSync(directory)
        ? (await readdir(directory)).filter((entry) => !entry.startsWith('.')).map((entry) => join(directory, entry))
        : [];

    if (scope) {
      return list(join(nodeModulesDirectory, scope));
    }
    const entries = await list(nodeModulesDirectory);
    const scoped = entries.filter((entry) => basename(entry).startsWith('@'));
    return [
      ...entries.filter((entry) => !scoped.includes(entry)),
      ...(await Promise.all(scoped.map((entry) => list(entry)))).flat(),
    ];
  }

  /**
   * The manifest of every package the project resolves, or only of those in `scope`, by the nearest `node_modules`
   * holding it, by name. A folder of `node_modules` whose name starts with `.` holds no package.
   */
  private static async readInstalledManifests(
    projectDirectory: string,
    scope?: string,
  ): Promise<{ directory: string; manifest: PackageManifest }[]> {
    const packages = new Map<string, { directory: string; manifest: PackageManifest }>();

    // Walk up from the project, so a package hoisted to a workspace root is found too.
    let directory = resolve(projectDirectory);
    while (true) {
      const nodeModulesDirectory = join(directory, 'node_modules');
      const manifests = await Promise.all(
        (await this.listPackageDirectories(nodeModulesDirectory, scope)).map(async (packageDirectory) => {
          const manifestPath = join(packageDirectory, 'package.json');
          return existsSync(manifestPath)
            ? {
                directory: packageDirectory,
                manifest: JSON.parse(await readFile(manifestPath, 'utf8')) as PackageManifest,
              }
            : undefined;
        }),
      );
      for (const found of manifests.filter((entry) => !!entry)) {
        if (!packages.has(found.manifest.name)) {
          packages.set(found.manifest.name, found);
        }
      }

      if (dirname(directory) === directory) {
        break;
      }
      directory = dirname(directory);
    }

    return [...packages.values()].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name));
  }
}
