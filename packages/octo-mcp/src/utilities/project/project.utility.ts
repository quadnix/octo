import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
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
 * A package found in a `node_modules`, with the programs its manifest's `bin` names, by name.
 */
type InstalledPackage = { bin: { [name: string]: string }; directory: string; name: string; version: string };

/**
 * The fields of a package's `package.json` that list what it depends on.
 */
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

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
  static async findInstalledPackages(projectDirectory: string): Promise<InstalledPackage[]> {
    const packages = new Map<string, InstalledPackage>();

    // Walk up from the project, so a package hoisted to a workspace root is found too.
    for (const directory of this.ancestors(projectDirectory)) {
      const scopeDirectory = join(directory, 'node_modules', '@quadnix');
      const entries = existsSync(scopeDirectory) ? await readdir(scopeDirectory) : [];
      for (const entry of entries.filter((name) => !name.startsWith('.'))) {
        const manifest = await this.readManifest(join(scopeDirectory, entry));
        if (manifest && !packages.has(manifest.name)) {
          const { bin = {}, name, version } = manifest;
          packages.set(name, { bin, directory: join(scopeDirectory, entry), name, version });
        }
      }
    }

    return [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Every package the project's own `package.json` depends on whose installed manifest depends on `packageName`, in
   * `dependencies` or `peerDependencies`, as the nearest `node_modules` holds it, by name.
   */
  static async findPackagesDependingOn(
    projectDirectory: string,
    packageName: string,
  ): Promise<{ directory: string; name: string; version: string }[]> {
    const packages: { directory: string; name: string; version: string }[] = [];
    for (const dependencyName of await this.readDependencyNames(projectDirectory)) {
      for (const directory of this.ancestors(projectDirectory)) {
        const packageDirectory = join(directory, 'node_modules', dependencyName);
        const manifest = await this.readManifest(packageDirectory);
        if (!manifest) {
          continue;
        }

        if (manifest.dependencies?.[packageName] ?? manifest.peerDependencies?.[packageName]) {
          packages.push({ directory: packageDirectory, name: manifest.name, version: manifest.version });
        }
        break;
      }
    }
    return packages;
  }

  /**
   * The name of every package the project's own `package.json` depends on, in any of its dependency fields; none
   * when the project has no `package.json`.
   */
  static async readDependencyNames(projectDirectory: string): Promise<string[]> {
    const manifest = await this.readManifest(projectDirectory);
    const names = DEPENDENCY_FIELDS.flatMap((field) => Object.keys(manifest?.[field] ?? {}));
    return [...new Set(names)].sort();
  }

  /**
   * The version range the project's own `package.json` lists `packageName` at, in any of its dependency fields;
   * `undefined` when it does not list it.
   */
  static async readDependencyRange(projectDirectory: string, packageName: string): Promise<string | undefined> {
    const manifest = await this.readManifest(projectDirectory);
    return DEPENDENCY_FIELDS.map((field) => manifest?.[field]?.[packageName]).find((range) => !!range);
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
   * `directory`, then each directory above it up to the filesystem root.
   */
  private static *ancestors(directory: string): Generator<string> {
    let current = resolve(directory);
    yield current;
    while (dirname(current) !== current) {
      current = dirname(current);
      yield current;
    }
  }

  /**
   * The `package.json` in `directory`, or `undefined` when it holds none.
   */
  private static async readManifest(directory: string): Promise<PackageManifest | undefined> {
    const manifestPath = join(directory, 'package.json');
    return existsSync(manifestPath) ? (JSON.parse(await readFile(manifestPath, 'utf8')) as PackageManifest) : undefined;
  }
}
