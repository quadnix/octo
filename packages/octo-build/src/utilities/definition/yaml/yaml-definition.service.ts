import { existsSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join, resolve } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import {
  type Constructable,
  DefinitionFileError,
  DefinitionSchemaError,
  DefinitionValueError,
  LocalStateProvider,
  type Octo,
  RemoteStateProvider,
  TestStateProvider,
} from '@quadnix/octo';
import type { JournalEventListener } from '@quadnix/octo-event-listeners/journal';
import type { LoggingEventListener } from '@quadnix/octo-event-listeners/logging';
import { Ajv2020 as Ajv } from 'ajv/dist/2020.js';
import { load } from 'js-yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));

type IYamlStateProvider =
  | { statePath: string; type: 'LocalStateProvider' }
  | {
      appId: string;
      checkInIntervalInSeconds?: number;
      environment?: ConstructorParameters<typeof RemoteStateProvider>[0]['environment'];
      lockContext?: string;
      organizationId: string;
      sessionId: string;
      statePath: string;
      type: 'RemoteStateProvider';
    };

interface IYamlDefinition {
  env: { key: string; kind: 'boolean' | 'number' | 'string'; value: unknown }[];
  extends?: IYamlStateProvider[];
  hooks: Array<{
    importPath: string;
    method: string;
  }>;
  imports: Array<{
    className: string;
    importPath: string;
  }>;
  modules: Array<{
    moduleClass: string;
    moduleId: string;
    moduleInputs: Record<string, unknown>;
  }>;
  rules?: string;
  settings: {
    listeners?: (
      | {
          type: 'JournalEventListener';
        }
      | {
          colorize?: boolean;
          level?: string;
          type: 'LoggingEventListener';
        }
    )[];
    stateProvider: IYamlStateProvider | { type: 'TestStateProvider' };
  };
  stores?: { name: string; stateProvider: IYamlStateProvider }[];
  tags: Array<{
    scope?: { moduleId?: string };
    tags: Record<string, unknown>;
  }>;
  terraform: {
    providers: Array<{
      accountId: string;
      accountName?: string;
      providerType: string;
      regionId: string;
      setRegionAttribute?: boolean;
      spec?: Record<string, unknown>;
    }>;
    requiredProviders: Record<string, { minVersion?: string; source: string }>;
    requiredVersion: string;
  };
  version: number;
}

/**
 * Reads a definition file and turns each section into the values {@link Octo} is booted with: the
 * one reader of `octo.yaml`, for the CLI and for any tool that reads a project the way the CLI does.
 *
 * @internal
 */
export class YamlDefinitionService {
  /**
   * The definition file a command reads when `OCTO_DEFINITION_FILE_PATH` names none.
   */
  static readonly DEFAULT_DEFINITION_FILE_PATH = 'octo.yaml';

  /**
   * What the environment variable overriding an `env` key is named: the key, after this prefix.
   */
  static readonly ENVIRONMENT_VARIABLE_PREFIX = 'OCTO_ENV_';

  /**
   * A value that is wholly one `${env.KEY}` reference, capturing the key.
   */
  private static readonly WHOLE_ENVIRONMENT_REFERENCE_PATTERN = /^\$\{env\.([^}]+)}$/;

  private readonly definition: IYamlDefinition;

  /**
   * The directory holding the definition file. Everything the definition names by relative path is
   * resolved against this, not against `process.cwd()`: `octo run-action` is invoked by terraform
   * from inside a terragrunt cache directory, so the cwd there is neither the project nor stable.
   */
  private readonly definitionDir: string;

  /**
   * @param definitionFilePath Path to the definition file.
   * @throws If the file is unreadable, or fails schema validation.
   */
  constructor(definitionFilePath: string) {
    definitionFilePath = resolve(process.cwd(), definitionFilePath);
    this.definitionDir = dirname(definitionFilePath);

    if (!existsSync(definitionFilePath)) {
      throw new DefinitionFileError('Cannot find definition file: ' + definitionFilePath, definitionFilePath);
    }

    try {
      const content = readFileSync(definitionFilePath, 'utf-8');
      this.definition = (load(content) || {}) as IYamlDefinition;
    } catch (error) {
      throw new DefinitionFileError('Unable to parse definition file: ' + error?.message, definitionFilePath);
    }

    this.validateDefinition();
  }

  /**
   * The environment variable that sets a value wholly one `${env.KEY}` reference: `OCTO_ENV_KEY`.
   * `undefined` for any other value.
   */
  static environmentVariableOf(value: unknown): string | undefined {
    const key = typeof value === 'string' ? value.match(this.WHOLE_ENVIRONMENT_REFERENCE_PATTERN)?.[1] : undefined;
    return key === undefined ? undefined : `${this.ENVIRONMENT_VARIABLE_PREFIX}${key}`;
  }

  /**
   * The absolute path of the definition file a command run in `directory` reads:
   * `OCTO_DEFINITION_FILE_PATH`, else {@link YamlDefinitionService.DEFAULT_DEFINITION_FILE_PATH},
   * against `directory`. The file may not exist.
   */
  static resolveDefinitionFilePath(directory: string): string {
    return resolve(directory, process.env.OCTO_DEFINITION_FILE_PATH || this.DEFAULT_DEFINITION_FILE_PATH);
  }

  /**
   * Checks a document against a schema in `resources`, naming every failure.
   *
   * @throws Naming the document, with each failure in `failures`.
   */
  private static validate(document: unknown, schemaFileName: string, documentName: string): void {
    const schemaPath = resolve(join(__dirname, '..', '..', '..', 'resources', schemaFileName));
    const validate = new Ajv({ allErrors: true, strict: true }).compile(JSON.parse(readFileSync(schemaPath, 'utf-8')));
    if (validate(document)) {
      return;
    }

    throw new DefinitionSchemaError(
      `${documentName} failed validation against schema!`,
      documentName,
      (validate.errors || []).map((e) => `  [${e.instancePath || '/'}] ${e.message}`),
    );
  }

  /**
   * The state provider the definition declares, as written, with its `statePath` anchored to the
   * definition file. Its `${env.KEY}` references are left as written; resolve a field with
   * {@link YamlDefinitionService.resolveEnvironmentValue}.
   */
  readStateProvider(): IYamlDefinition['settings']['stateProvider'] {
    const stateProvider = this.definition.settings.stateProvider;
    if (stateProvider.type === 'TestStateProvider') {
      return stateProvider;
    }
    return { ...stateProvider, statePath: resolve(this.definitionDir, stateProvider.statePath) };
  }

  /**
   * Substitutes `${env.KEY}` references in a value with what the definition's `env` block declares,
   * wherever in a string they sit.
   *
   * Arrays and objects are walked, because a module input is as nested as its schema: a reference
   * can sit inside a list of images, or a key of an object, as readily as at the top level.
   *
   * @throws If a value holds one of its own ancestors, which no substitution over it terminates on.
   */
  resolveEnvironmentValue<T>(value: unknown): T {
    return this.resolveNestedEnvironmentValue(value, new Set());
  }

  /**
   * Builds the `IStateProvider` of every app's state the definition extends, in the order listed.
   */
  resolveExtends(): (LocalStateProvider | RemoteStateProvider)[] {
    return (this.definition.extends ?? []).map((stateProvider) => this.buildStateProvider(stateProvider));
  }

  /**
   * Imports the hook callbacks the definition names, in the shape {@link Octo.registerHooks} takes.
   */
  async resolveHooks(): Promise<{
    postCommitHooks?: { handle: any }[];
    postModelActionHooks?: { action: any; handle: any }[];
    postResourceActionHooks?: { action: any; handle: any }[];
    preCommitHooks?: { handle: any }[];
    preModelActionHooks?: { action: any; handle: any }[];
    preResourceActionHooks?: { action: any; handle: any }[];
  }> {
    const hooks: Awaited<ReturnType<YamlDefinitionService['resolveHooks']>> = {
      postCommitHooks: [],
      postModelActionHooks: [],
      postResourceActionHooks: [],
      preCommitHooks: [],
      preModelActionHooks: [],
      preResourceActionHooks: [],
    };

    if (!this.definition.hooks?.length) {
      return hooks;
    }

    for (const hookDef of this.definition.hooks) {
      const { importPath, method } = hookDef;

      const importedHooks = ((await this.importExport(importPath, method)) as () => any)();
      hooks.postCommitHooks!.push(...(importedHooks.postCommitHooks || []));
      hooks.postModelActionHooks!.push(...(importedHooks.postModelActionHooks || []));
      hooks.postResourceActionHooks!.push(...(importedHooks.postResourceActionHooks || []));
      hooks.preCommitHooks!.push(...(importedHooks.preCommitHooks || []));
      hooks.preModelActionHooks!.push(...(importedHooks.preModelActionHooks || []));
      hooks.preResourceActionHooks!.push(...(importedHooks.preResourceActionHooks || []));
    }

    return hooks;
  }

  /**
   * Imports every module class the definition's `imports` block names.
   */
  async resolveImports(): Promise<{ className: Constructable<any> }[]> {
    const imports: Awaited<ReturnType<YamlDefinitionService['resolveImports']>> = [];

    if (!this.definition.imports?.length) {
      return imports;
    }

    for (const importDef of this.definition.imports) {
      const { className, importPath } = importDef;

      imports.push({ className: (await this.importExport(importPath, className)) as Constructable<any> });
    }

    return imports;
  }

  /**
   * The listeners the definition lists. The logging listener writes to stderr, so stdout carries only
   * a command's own output.
   */
  async resolveListeners(): Promise<
    {
      args?: unknown[];
      metadata?: Record<string, string>;
      type: Constructable<JournalEventListener | LoggingEventListener>;
    }[]
  > {
    const listeners: Awaited<ReturnType<YamlDefinitionService['resolveListeners']>> = [];

    if (!this.definition.settings?.listeners?.length) {
      return listeners;
    }

    for (const listenerDef of this.definition.settings.listeners) {
      if (listenerDef.type === 'JournalEventListener') {
        const imported = await import('@quadnix/octo-event-listeners/journal');
        listeners.push({ type: imported.JournalEventListener });
      } else if (listenerDef.type === 'LoggingEventListener') {
        const imported = await import('@quadnix/octo-event-listeners/logging');
        // Default to whether stderr is a terminal, so a redirected log carries no escape codes. An
        // explicit `colorize:` in the definition still wins.
        listeners.push({
          args: [
            {
              colorize: listenerDef.colorize ?? Boolean(process.stderr.isTTY),
              level: listenerDef.level ?? 'info',
            },
          ],
          type: imported.LoggingEventListener,
        });
      }
    }

    return listeners;
  }

  /**
   * Pairs each `modules` entry with its imported class, and resolves its inputs: `${env.KEY}`
   * references first, then `${import <path>#<export>}` references.
   */
  async resolveModules(imports: Awaited<ReturnType<YamlDefinitionService['resolveImports']>>): Promise<
    {
      moduleClass: Constructable<any>;
      moduleId: string;
      moduleInputs: Record<string, unknown>;
    }[]
  > {
    const modules: Awaited<ReturnType<YamlDefinitionService['resolveModules']>> = [];

    if (!this.definition.modules?.length) {
      return modules;
    }

    for (const moduleDef of this.definition.modules) {
      const { moduleClass, moduleId, moduleInputs } = moduleDef;
      const importedModule = imports.find((i) => i.className.name === moduleClass);
      if (!importedModule) {
        throw new DefinitionValueError(
          `Invalid module definition for moduleId="${moduleId}": "${moduleClass}" not found in "imports"!`,
          moduleId,
        );
      }
      const module = { moduleClass: importedModule.className, moduleId, moduleInputs };

      for (const [key, value] of Object.entries(module.moduleInputs || {})) {
        module.moduleInputs[key] = await this.resolveImportReferences(this.resolveEnvironmentValue(value));
      }

      modules.push(module);
    }

    return modules;
  }

  /**
   * The version of octo, and of every package the definition imports a module from, by package name:
   * what this app's state is generated on. A path of the app's own is no package, and is left out.
   */
  resolvePackageVersions(): { [packageName: string]: string } {
    const versions: { [packageName: string]: string } = {};
    const specifiers = ['@quadnix/octo', ...(this.definition.imports ?? []).map((i) => i.importPath)].filter(
      (specifier) => !specifier.startsWith('.') && !specifier.startsWith('/'),
    );

    for (const specifier of specifiers) {
      const packageName = specifier
        .split('/')
        .slice(0, specifier.startsWith('@') ? 2 : 1)
        .join('/');
      if (packageName in versions) {
        continue;
      }

      // The nearest package.json above the file the specifier resolves to that names the package.
      let directory: string;
      try {
        directory = dirname(fileURLToPath(this.resolveImportPath(specifier)));
      } catch {
        continue;
      }
      while (directory !== dirname(directory)) {
        const packageJsonPath = join(directory, 'package.json');
        if (existsSync(packageJsonPath)) {
          const { name, version } = JSON.parse(readFileSync(packageJsonPath, 'utf-8'));
          if (name === packageName) {
            versions[packageName] = version;
            break;
          }
        }
        directory = dirname(directory);
      }
    }

    return versions;
  }

  /**
   * The rules of the rules file: the one the definition's `rules` names, relative to the definition
   * file, else `rules.yaml` beside it. `undefined` when the default file is missing and not required;
   * a file `rules` names is always required.
   *
   * @throws If a required rules file is missing, is not YAML, or fails `rules-v1.schema.json`.
   */
  resolveRules({ required = false }: { required?: boolean } = {}): Parameters<Octo['registerRules']>[0] | undefined {
    const rulesFilePath = resolve(this.definitionDir, this.definition.rules ?? 'rules.yaml');
    if (!existsSync(rulesFilePath)) {
      if (required || this.definition.rules !== undefined) {
        throw new DefinitionFileError(`Rules file not found at "${rulesFilePath}"!`, rulesFilePath);
      }
      return undefined;
    }

    let document: unknown;
    try {
      document = load(readFileSync(rulesFilePath, 'utf-8'));
    } catch (error) {
      throw new DefinitionFileError(`Unable to parse rules file "${rulesFilePath}": ${error?.message}`, rulesFilePath);
    }
    YamlDefinitionService.validate(document, 'rules-v1.schema.json', `Rules file "${rulesFilePath}"`);

    return (document as { rules: Parameters<Octo['registerRules']>[0] }).rules;
  }

  /**
   * How often terraform state is checked into the state provider while a terraform command runs, or
   * `undefined` for the default. Only `RemoteStateProvider` sets it.
   */
  resolveStateCheckInIntervalInMs(): number | undefined {
    const stateProvider = this.definition.settings.stateProvider;
    if (stateProvider.type !== 'RemoteStateProvider' || stateProvider.checkInIntervalInSeconds === undefined) {
      return undefined;
    }

    return stateProvider.checkInIntervalInSeconds * 1000;
  }

  /**
   * Builds the `IStateProvider` the definition asks for.
   */
  resolveStateProvider(): { type: LocalStateProvider | RemoteStateProvider | TestStateProvider } {
    const stateProvider = this.definition.settings.stateProvider;
    if (stateProvider.type === 'TestStateProvider') {
      return {
        type: new TestStateProvider(),
      };
    }
    return { type: this.buildStateProvider(stateProvider) };
  }

  /**
   * Builds each store the definition reads, by name, in the order listed.
   */
  resolveStores(): { name: string; stateProvider: LocalStateProvider | RemoteStateProvider }[] {
    return (this.definition.stores ?? []).map(({ name, stateProvider }) => ({
      name,
      stateProvider: this.buildStateProvider(stateProvider),
    }));
  }

  /**
   * The tag registrations the definition declares, in the shape `Octo.registerTags()` takes.
   *
   * A `scope` naming a `moduleId` reaches that module's resources; an absent or empty one reaches
   * every resource of the run.
   */
  resolveTags(): Parameters<Octo['registerTags']>[0] {
    const tags: ReturnType<YamlDefinitionService['resolveTags']> = [];

    if (!this.definition.tags?.length) {
      return tags;
    }

    for (const tagDefinition of this.definition.tags) {
      const resolvedTags: { [key: string]: string } = {};
      for (const [key, value] of Object.entries(tagDefinition.tags)) {
        // A tag value is always a string, so an `${env.KEY}` declared as a number or a boolean is
        // rendered rather than handed to the resource as the kind it was declared with.
        resolvedTags[key] = String(this.resolveEnvironmentValue(value));
      }

      tags.push({ scope: tagDefinition.scope || {}, tags: resolvedTags });
    }

    return tags;
  }

  /**
   * The terraform version, required providers, and provider blocks the definition declares.
   */
  resolveTerraformOptions(): {
    providers: {
      accountId: string;
      accountName: string | undefined;
      providerType: string;
      regionId: string;
      setRegionAttribute: boolean | undefined;
      spec: Record<string, unknown>;
    }[];
    requiredProviders: Record<string, { minVersion?: string; source: string }>;
    requiredVersion: string;
  } {
    const terraform = this.definition.terraform;

    const providers = terraform.providers.map((p) => {
      const spec: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(p.spec || {})) {
        spec[key] = this.resolveEnvironmentValue(value);
      }

      return {
        accountId: this.resolveEnvironmentValue<string>(p.accountId),
        accountName: p.accountName ? this.resolveEnvironmentValue<string>(p.accountName) : undefined,
        providerType: p.providerType,
        regionId: this.resolveEnvironmentValue<string>(p.regionId),
        // Passed through as-is: undefined lets octo apply its per-provider-type default.
        setRegionAttribute: p.setRegionAttribute,
        spec,
      };
    });

    return {
      providers,
      requiredProviders: terraform.requiredProviders,
      requiredVersion: this.resolveEnvironmentValue<string>(terraform.requiredVersion),
    };
  }

  /**
   * Builds one local or remote state provider. Its paths are anchored to the definition file for the
   * same reason imports are: `run-action` runs with terragrunt's cache directory as its cwd, and a
   * state path resolved from there would point at an empty directory - the action would read no
   * prior state and write its result nowhere useful.
   */
  private buildStateProvider(stateProvider: IYamlStateProvider): LocalStateProvider | RemoteStateProvider {
    if (stateProvider.type === 'LocalStateProvider') {
      return new LocalStateProvider(resolve(this.definitionDir, stateProvider.statePath));
    } else if (stateProvider.type === 'RemoteStateProvider') {
      return new RemoteStateProvider({
        appId: this.resolveEnvironmentValue<string>(stateProvider.appId),
        environment: stateProvider.environment,
        localStateDirectoryPath: resolve(this.definitionDir, stateProvider.statePath),
        lockContext: stateProvider.lockContext
          ? this.resolveEnvironmentValue<string>(stateProvider.lockContext)
          : undefined,
        organizationId: this.resolveEnvironmentValue<string>(stateProvider.organizationId),
        // Resolved from the shell: a session is a credential, and a credential written into the
        // definition file is a credential committed beside the state it reaches.
        sessionId: this.resolveEnvironmentValue<string>(stateProvider.sessionId),
      });
    } else {
      throw new DefinitionValueError('Invalid state provider!', 'settings.stateProvider');
    }
  }

  /**
   * Imports one export of a definition-file import specifier.
   */
  private async importExport(importPath: string, exportName: string): Promise<unknown> {
    try {
      const resolvedImport = this.resolveImportPath(importPath);
      const imported = await import(resolvedImport);
      if (!imported[exportName]) {
        throw new DefinitionValueError(
          `Unable to find export "${exportName}" in path "${resolvedImport}"!`,
          importPath,
        );
      }
      return imported[exportName];
    } catch (error) {
      throw new DefinitionValueError(
        `Failed to import path "${importPath}": ${error?.message || String(error)}`,
        importPath,
      );
    }
  }

  /**
   * The value the definition's `env` block declares for a key, read in the kind the block gives it.
   * Only `OCTO_ENV_KEY` in the environment overrides the declared value; a bare `KEY` never does.
   */
  private readEnvironmentKey(key: string): boolean | number | string {
    // `env` is optional in the schema, so a definition can reference `${env.X}` without declaring
    // one. Treat that as an empty block and let the "not found" error below report it.
    const environmentKey = (this.definition.env ?? []).find((e) => e.key === key);
    if (!environmentKey) {
      throw new DefinitionValueError(`Key "${key}" not found under "env"!`, key);
    }

    const resolvedValue =
      process.env[`${YamlDefinitionService.ENVIRONMENT_VARIABLE_PREFIX}${key}`] || environmentKey.value;

    const { kind } = environmentKey;
    switch (kind) {
      case 'boolean': {
        // A shell always supplies a string, and `Boolean("false")` is `true`. Parse the string form
        // rather than coercing it, and reject anything that is not plainly a boolean.
        if (typeof resolvedValue === 'boolean') {
          return resolvedValue;
        }
        const normalizedValue = String(resolvedValue).trim().toLowerCase();
        if (normalizedValue === 'true') {
          return true;
        } else if (normalizedValue === 'false') {
          return false;
        } else {
          throw new DefinitionValueError(`Value "${resolvedValue}" for key "${key}" is not a boolean!`, key);
        }
      }
      case 'number': {
        return Number(resolvedValue);
      }
      default: {
        return String(resolvedValue);
      }
    }
  }

  /**
   * Substitutes `${env.KEY}` references in a string with what the definition's `env` block declares.
   * A string that is wholly one reference takes the key's kind; a reference inside a longer string is
   * rendered into it. Anything holding no reference is returned as it came.
   */
  private resolveEnvironmentReference<T>(value: unknown): T {
    if (typeof value !== 'string') {
      return value as T;
    }

    const wholeReference = value.match(YamlDefinitionService.WHOLE_ENVIRONMENT_REFERENCE_PATTERN);
    if (wholeReference) {
      return this.readEnvironmentKey(wholeReference[1]) as T;
    }

    return value.replace(/\$\{env\.([^}]+)}/g, (_, key: string) => String(this.readEnvironmentKey(key))) as T;
  }

  /**
   * Resolves a definition-file import specifier to something `import()` can load.
   *
   * A relative path resolves against the **definition file's own directory**. It cannot resolve
   * against the current working directory: terraform invokes `octo run-action` from inside a
   * terragrunt cache directory, so a definition saying `./dist/index.js` - which is what every
   * generated app says - would be looked for under the cache and never found.
   *
   * A bare specifier resolves against the **user's project root**, not octo-build's own install
   * directory - node would otherwise resolve it from wherever octo-build happens to live. A flat
   * `node_modules` hides that; a linked store does not, and there the user's own dependencies are
   * invisible.
   */
  private resolveImportPath(importPath: string): string {
    if (importPath.startsWith('.') || importPath.startsWith('/')) {
      return resolve(this.definitionDir, importPath);
    }

    const requireFromProject = createRequire(join(this.definitionDir, 'package.json'));
    return pathToFileURL(requireFromProject.resolve(importPath)).href;
  }

  /**
   * Walks a value, substituting every `${import <path>#<export>}` reference it holds at any depth
   * with that export. A reference is the whole value; one inside a longer string is refused.
   */
  private async resolveImportReferences(value: unknown): Promise<unknown> {
    if (typeof value === 'string') {
      const wholeReference = value.match(/^\$\{import ([^#}]+)#([^}]+)}$/);
      if (wholeReference) {
        return this.importExport(wholeReference[1].trim(), wholeReference[2].trim());
      }
      if (value.includes('${import ')) {
        throw new DefinitionValueError(`Reference "${value}" must be the whole value!`, value);
      }
      return value;
    }

    if (Array.isArray(value)) {
      return Promise.all(value.map((v) => this.resolveImportReferences(v)));
    }

    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await this.resolveImportReferences(v)])),
      );
    }

    return value;
  }

  /**
   * Walks a value, substituting every `${env.KEY}` reference it holds at any depth.
   *
   * `ancestors` is the chain currently being walked rather than everything already seen. A YAML
   * anchor used in two places points one node at two parents, which resolves twice and is no cycle;
   * a node reappearing beneath itself is one, and walking it never ends.
   *
   * @throws If a value holds one of its own ancestors.
   */
  private resolveNestedEnvironmentValue<T>(value: unknown, ancestors: Set<object>): T {
    if (value === null || typeof value !== 'object') {
      return this.resolveEnvironmentReference(value);
    }

    if (ancestors.has(value)) {
      throw new DefinitionSchemaError('Definition holds a value that contains itself!', 'Definition file', [
        'A value contains itself.',
      ]);
    }
    ancestors.add(value);

    const resolvedValue = Array.isArray(value)
      ? value.map((v) => this.resolveNestedEnvironmentValue(v, ancestors))
      : Object.fromEntries(
          Object.entries(value).map(([key, v]) => [key, this.resolveNestedEnvironmentValue(v, ancestors)]),
        );

    ancestors.delete(value);
    return resolvedValue as T;
  }

  /**
   * Checks the definition against `octo-v1.schema.json`.
   */
  private validateDefinition(): void {
    if (!this.definition?.version || typeof this.definition?.version !== 'number') {
      throw new DefinitionSchemaError(
        `Definition version "${this.definition?.version}" must be a number!`,
        'Definition file',
      );
    }
    if (this.definition.version !== 1) {
      throw new DefinitionSchemaError(
        `Could not find schema for version "${this.definition.version}"!`,
        'Definition file',
      );
    }

    YamlDefinitionService.validate(this.definition, 'octo-v1.schema.json', 'Definition file');
  }
}
