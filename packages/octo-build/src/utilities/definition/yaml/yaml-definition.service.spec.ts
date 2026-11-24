import { mkdir, mkdtemp, readFile, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { jest } from '@jest/globals';
import { YamlDefinitionService } from './yaml-definition.service.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string => join(__dirname, '..', '..', '..', '..', 'test', 'resources', name);

describe('YamlDefinitionService UT', () => {
  describe('environmentVariableOf()', () => {
    it('should name no variable for a value that is not wholly one reference', () => {
      expect(YamlDefinitionService.environmentVariableOf('a-session')).toBeUndefined();
      expect(YamlDefinitionService.environmentVariableOf('arn:${env.KEY}')).toBeUndefined();
      expect(YamlDefinitionService.environmentVariableOf(42)).toBeUndefined();
    });

    it('should name the variable overriding the key a value references', () => {
      expect(YamlDefinitionService.environmentVariableOf('${env.OCTO_SESSION}')).toBe('OCTO_ENV_OCTO_SESSION');
    });
  });

  describe('resolveDefinitionFilePath()', () => {
    afterEach(() => {
      delete process.env.OCTO_DEFINITION_FILE_PATH;
    });

    it('should resolve octo.yaml in the directory', () => {
      expect(YamlDefinitionService.resolveDefinitionFilePath('/project')).toBe('/project/octo.yaml');
    });

    it('should resolve the file OCTO_DEFINITION_FILE_PATH names against the directory', () => {
      process.env.OCTO_DEFINITION_FILE_PATH = 'infrastructure/octo.yml';

      expect(YamlDefinitionService.resolveDefinitionFilePath('/project')).toBe('/project/infrastructure/octo.yml');
    });
  });

  describe('readStateProvider()', () => {
    it('should read the state provider as written, with its state path beside the definition file', () => {
      const definition = new YamlDefinitionService(fixture('remote-state-definition.yml'));

      expect(definition.readStateProvider()).toEqual({
        appId: 'an-app',
        checkInIntervalInSeconds: 30,
        environment: 'local',
        organizationId: 'an-organization',
        sessionId: 'a-session',
        statePath: join(dirname(fixture('remote-state-definition.yml')), '.octo'),
        type: 'RemoteStateProvider',
      });
    });
  });

  describe('resolveEnvironmentValue()', () => {
    const environmentKeys = [
      'OCTO_ENV_OCTO_TEST_BOOLEAN_TRUE',
      'OCTO_ENV_OCTO_TEST_BOOLEAN_FALSE',
      'OCTO_ENV_OCTO_TEST_STRING',
      'OCTO_TEST_STRING',
    ];

    afterEach(() => {
      for (const key of environmentKeys) {
        delete process.env[key];
      }
    });

    it('should resolve a boolean from its yaml default', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_BOOLEAN_TRUE}')).toBe(true);
      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_BOOLEAN_FALSE}')).toBe(false);
    });

    it('should resolve a shell-supplied "false" to false, not to true', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      process.env.OCTO_ENV_OCTO_TEST_BOOLEAN_TRUE = 'false';
      process.env.OCTO_ENV_OCTO_TEST_BOOLEAN_FALSE = 'TRUE';

      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_BOOLEAN_TRUE}')).toBe(false);
      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_BOOLEAN_FALSE}')).toBe(true);
    });

    it('should reject a value that is not a boolean', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      process.env.OCTO_ENV_OCTO_TEST_BOOLEAN_TRUE = 'yes';

      expect(() => definition.resolveEnvironmentValue('${env.OCTO_TEST_BOOLEAN_TRUE}')).toThrow(
        'Value "yes" for key "OCTO_TEST_BOOLEAN_TRUE" is not a boolean!',
      );
    });

    it('should not let a variable named like the key override it', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      process.env.OCTO_TEST_STRING = 'from the shell';

      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_STRING}')).toBe('hello');
    });

    it('should let the key prefixed with OCTO_ENV_ override it', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      process.env.OCTO_ENV_OCTO_TEST_STRING = 'from the shell';

      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_STRING}')).toBe('from the shell');
    });

    it('should resolve numbers and strings', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_NUMBER}')).toBe(42);
      expect(definition.resolveEnvironmentValue('${env.OCTO_TEST_STRING}')).toBe('hello');
    });

    it('should render a reference inside a longer string', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      expect(
        definition.resolveEnvironmentValue('arn:${env.OCTO_TEST_STRING}:${env.OCTO_TEST_NUMBER}:${{app.model.app}}'),
      ).toBe('arn:hello:42:${{app.model.app}}');
    });

    it('should resolve a reference nested in an array of objects', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      expect(
        definition.resolveEnvironmentValue([
          { imageTag: '${env.OCTO_TEST_STRING}', replicas: '${env.OCTO_TEST_NUMBER}' },
          { imageTag: 'literal' },
        ]),
      ).toEqual([{ imageTag: 'hello', replicas: 42 }, { imageTag: 'literal' }]);
    });

    it('should resolve one node reached twice, which a YAML anchor produces', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));
      const shared = { imageTag: '${env.OCTO_TEST_STRING}' };

      expect(definition.resolveEnvironmentValue({ first: shared, second: shared })).toEqual({
        first: { imageTag: 'hello' },
        second: { imageTag: 'hello' },
      });
    });

    it('should report a value that contains itself', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));
      const cyclic: Record<string, unknown> = { imageTag: '${env.OCTO_TEST_STRING}' };
      cyclic.self = cyclic;

      expect(() => definition.resolveEnvironmentValue(cyclic)).toThrowErrorMatchingInlineSnapshot(
        `"Definition holds a value that contains itself!"`,
      );
    });

    it('should leave a value carrying no reference alone', () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      expect(definition.resolveEnvironmentValue({ a: [1, 'two', null], b: { c: true } })).toEqual({
        a: [1, 'two', null],
        b: { c: true },
      });
    });

    it('should report a missing key when the definition declares no "env" block', () => {
      const definition = new YamlDefinitionService(fixture('terraform-minimal-definition.yml'));

      expect(() => definition.resolveEnvironmentValue('${env.DOES_NOT_EXIST}')).toThrow(
        'Key "DOES_NOT_EXIST" not found under "env"!',
      );
    });
  });

  describe('resolveExtends()', () => {
    it('should extend no state when the definition names none', () => {
      const definition = new YamlDefinitionService(fixture('terraform-minimal-definition.yml'));

      expect(definition.resolveExtends()).toEqual([]);
    });

    it('should resolve each extended state against the definition file', async () => {
      const definitionDirectory = await mkdtemp(join(tmpdir(), 'octo-definition-'));
      const definitionFilePath = join(definitionDirectory, 'octo.yml');
      const definition = await readFile(fixture('terraform-minimal-definition.yml'), 'utf-8');
      await writeFile(
        definitionFilePath,
        `${definition}\nextends:\n  - type: LocalStateProvider\n    statePath: ../commons/.octo\n`,
      );

      const [stateProvider] = new YamlDefinitionService(definitionFilePath).resolveExtends();
      expect(stateProvider['localStateDirectoryPath']).toBe(join(dirname(definitionDirectory), 'commons', '.octo'));
    });
  });

  describe('resolveImports()', () => {
    const projectRoot = join(__dirname, '..', '..', '..', '..');

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should resolve a bare specifier from the project root', async () => {
      jest.spyOn(process, 'cwd').mockReturnValue(projectRoot);
      const definition = new YamlDefinitionService(fixture('bare-import-definition.yml'));

      const imports = await definition.resolveImports();

      expect(imports).toHaveLength(1);
      expect(imports[0].className.name).toBe('Octo');
    });

    // That a bare specifier is anchored to the project root rather than to octo-build's own install
    // directory cannot be asserted here: jest's module registry resolves `createRequire()` through
    // its own resolver from `rootDir`, ignoring the filename it is handed. Only a real node process
    // exercises the anchoring.

    it('should report the specifier as written when it cannot be found', async () => {
      const definition = new YamlDefinitionService(fixture('missing-import-definition.yml'));

      await expect(definition.resolveImports()).rejects.toThrow('Failed to import path "@quadnix/does-not-exist"');
    });
  });

  describe('resolveListeners()', () => {
    let originalStderrIsTerminal: boolean | undefined;

    beforeEach(() => {
      originalStderrIsTerminal = process.stderr.isTTY;
    });

    afterEach(() => {
      process.stderr.isTTY = originalStderrIsTerminal as boolean;
    });

    it('should return the journal listener when the definition lists it', async () => {
      const definitionFilePath = join(await mkdtemp(join(tmpdir(), 'octo-definition-')), 'octo.yml');
      const definition = await readFile(fixture('env-kinds-definition.yml'), 'utf-8');
      await writeFile(
        definitionFilePath,
        definition.replace("    - type: 'LoggingEventListener'", "    - type: 'JournalEventListener'"),
      );

      const listeners = await new YamlDefinitionService(definitionFilePath).resolveListeners();
      expect(listeners.map(({ type }) => type.name)).toEqual(['JournalEventListener']);
    });

    it('should default colorize to whether stderr is a terminal', async () => {
      const definition = new YamlDefinitionService(fixture('env-kinds-definition.yml'));

      process.stderr.isTTY = false;
      const whenRedirected = await definition.resolveListeners();
      expect((whenRedirected[0].args![0] as { colorize: boolean }).colorize).toBe(false);

      process.stderr.isTTY = true;
      const whenATerminal = await definition.resolveListeners();
      expect((whenATerminal[0].args![0] as { colorize: boolean }).colorize).toBe(true);
    });
  });

  describe('resolveModules()', () => {
    const projectRoot = join(__dirname, '..', '..', '..', '..');

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should refuse an import reference inside a longer string', async () => {
      jest.spyOn(process, 'cwd').mockReturnValue(projectRoot);
      const definition = new YamlDefinitionService(fixture('import-reference-in-string-definition.yml'));

      await expect(definition.resolveModules(await definition.resolveImports())).rejects.toThrow(
        'Reference "./${import ./import-reference/upload.js#skipSourceMaps}" must be the whole value!',
      );
    });

    it('should refuse an import reference naming a missing export', async () => {
      jest.spyOn(process, 'cwd').mockReturnValue(projectRoot);
      const definition = new YamlDefinitionService(fixture('import-reference-missing-export-definition.yml'));

      await expect(definition.resolveModules(await definition.resolveImports())).rejects.toThrow(
        'Unable to find export "doesNotExist"',
      );
    });

    it('should resolve an import reference to the export it names, at any depth', async () => {
      jest.spyOn(process, 'cwd').mockReturnValue(projectRoot);
      const definition = new YamlDefinitionService(fixture('import-reference-definition.yml'));

      const [{ moduleInputs }] = await definition.resolveModules(await definition.resolveImports());
      const filter = moduleInputs.filter as (filePath: string) => boolean;
      const [nested] = moduleInputs.nested as { name: string; transform: (filePath: string) => boolean }[];

      expect(filter('index.html')).toBe(true);
      expect(filter('index.js.map')).toBe(false);
      expect(nested.name).toBe('website');
      expect(nested.transform).toBe(filter);
    });
  });

  describe('resolveStateCheckInIntervalInMs()', () => {
    it.each([
      [4, 'must be >= 5'],
      [61, 'must be <= 60'],
    ])('should throw on an interval of %i seconds', async (seconds, failure) => {
      const definitionFilePath = join(await mkdtemp(join(tmpdir(), 'octo-definition-')), 'octo.yml');
      const definition = await readFile(fixture('remote-state-definition.yml'), 'utf-8');
      await writeFile(
        definitionFilePath,
        definition.replace('checkInIntervalInSeconds: 30', `checkInIntervalInSeconds: ${seconds}`),
      );

      expect(() => new YamlDefinitionService(definitionFilePath)).toThrow(
        expect.objectContaining({
          failures: expect.arrayContaining([`  [/settings/stateProvider/checkInIntervalInSeconds] ${failure}`]),
        }),
      );
    });

    it('should return nothing when the definition sets no interval', () => {
      const definition = new YamlDefinitionService(fixture('terraform-minimal-definition.yml'));

      expect(definition.resolveStateCheckInIntervalInMs()).toBeUndefined();
    });

    it('should return the interval in milliseconds', () => {
      const definition = new YamlDefinitionService(fixture('remote-state-definition.yml'));

      expect(definition.resolveStateCheckInIntervalInMs()).toBe(30 * 1000);
    });
  });

  describe('resolvePackageVersions()', () => {
    it('should resolve the version of octo and of every package a module is imported from', async () => {
      const octoPackage = JSON.parse(await readFile(join(__dirname, '../../../../../octo/package.json'), 'utf-8'));

      const versions = new YamlDefinitionService(fixture('terraform-minimal-definition.yml')).resolvePackageVersions();

      expect(versions).toEqual({ '@quadnix/octo': octoPackage.version });
    });
  });

  describe('resolveRules()', () => {
    const teamTag = [
      'rules:',
      '  - name: team-tag',
      '    reason: Every bill names a team.',
      '    select: resources',
      '    assert: "\'team\' in self.tags"',
    ].join('\n');

    /**
     * A minimal definition in a directory of its own, with `rules` naming its rules file if given.
     */
    async function writeDefinition(
      rules?: string,
    ): Promise<{ definitionDirectory: string; definitionFilePath: string }> {
      const definitionDirectory = await mkdtemp(join(tmpdir(), 'octo-definition-'));
      const definitionFilePath = join(definitionDirectory, 'octo.yml');
      const definition = await readFile(fixture('terraform-minimal-definition.yml'), 'utf-8');
      await writeFile(definitionFilePath, rules === undefined ? definition : `${definition}\nrules: ${rules}\n`);
      return { definitionDirectory, definitionFilePath };
    }

    it('should throw error when a required rules file is missing', async () => {
      const { definitionDirectory, definitionFilePath } = await writeDefinition();

      expect(() => new YamlDefinitionService(definitionFilePath).resolveRules({ required: true })).toThrow(
        `Rules file not found at "${join(definitionDirectory, 'rules.yaml')}"!`,
      );
    });

    it('should throw error when the rules file the definition names is missing', async () => {
      const { definitionDirectory, definitionFilePath } = await writeDefinition('policies/rules.yaml');

      expect(() => new YamlDefinitionService(definitionFilePath).resolveRules()).toThrow(
        `Rules file not found at "${join(definitionDirectory, 'policies', 'rules.yaml')}"!`,
      );
    });

    it('should throw error when the rules file fails its schema', async () => {
      const { definitionDirectory, definitionFilePath } = await writeDefinition();
      await writeFile(join(definitionDirectory, 'rules.yaml'), 'rules:\n  - name: team-tag\nversion: 1\n');

      let error: unknown;
      try {
        new YamlDefinitionService(definitionFilePath).resolveRules();
      } catch (e) {
        error = e;
      }
      expect((error as Error).message).toBe(
        `Rules file "${join(definitionDirectory, 'rules.yaml')}" failed validation against schema!`,
      );
      expect(error!['failures']).toEqual([
        '  [/] must NOT have additional properties',
        "  [/rules/0] must have required property 'assert'",
        "  [/rules/0] must have required property 'reason'",
        "  [/rules/0] must have required property 'select'",
      ]);
    });

    it('should return nothing when there is no rules file', async () => {
      const { definitionFilePath } = await writeDefinition();

      expect(new YamlDefinitionService(definitionFilePath).resolveRules()).toBeUndefined();
    });

    it('should read rules.yaml beside the definition file', async () => {
      const { definitionDirectory, definitionFilePath } = await writeDefinition();
      await writeFile(join(definitionDirectory, 'rules.yaml'), teamTag);

      expect(new YamlDefinitionService(definitionFilePath).resolveRules()).toEqual([
        { assert: "'team' in self.tags", name: 'team-tag', reason: 'Every bill names a team.', select: 'resources' },
      ]);
    });

    it('should read the rules file the definition names, relative to the definition file', async () => {
      const { definitionDirectory, definitionFilePath } = await writeDefinition('policies/shop.yaml');
      await mkdir(join(definitionDirectory, 'policies'));
      await writeFile(join(definitionDirectory, 'policies', 'shop.yaml'), teamTag);

      expect(new YamlDefinitionService(definitionFilePath).resolveRules()).toEqual([
        { assert: "'team' in self.tags", name: 'team-tag', reason: 'Every bill names a team.', select: 'resources' },
      ]);
    });
  });

  describe('resolveStores()', () => {
    it('should read no store when the definition names none', () => {
      const definition = new YamlDefinitionService(fixture('terraform-minimal-definition.yml'));

      expect(definition.resolveStores()).toEqual([]);
    });

    it('should resolve each store against the definition file, by name', async () => {
      const definitionDirectory = await mkdtemp(join(tmpdir(), 'octo-definition-'));
      const definitionFilePath = join(definitionDirectory, 'octo.yml');
      const definition = await readFile(fixture('terraform-minimal-definition.yml'), 'utf-8');
      await writeFile(
        definitionFilePath,
        `${definition}\nstores:\n  - name: commons\n    stateProvider:\n      type: LocalStateProvider\n      statePath: ../commons/.octo\n`,
      );

      const [{ name, stateProvider }] = new YamlDefinitionService(definitionFilePath).resolveStores();
      expect(name).toBe('commons');
      expect(stateProvider['localStateDirectoryPath']).toBe(join(dirname(definitionDirectory), 'commons', '.octo'));
    });
  });

  describe('resolveTags()', () => {
    it('should return nothing when the definition declares no "tags" block', () => {
      const definition = new YamlDefinitionService(fixture('terraform-minimal-definition.yml'));

      expect(definition.resolveTags()).toEqual([]);
    });

    it('should parse every scope, and render an env-resolved value as a string', () => {
      const definition = new YamlDefinitionService(fixture('tags-definition.yml'));

      expect(definition.resolveTags()).toEqual([
        // An absent scope is the global scope, same as an empty one.
        { scope: {}, tags: { BudgetCode: '4815', ManagedBy: 'octo' } },
        { scope: {}, tags: { Owner: 'platform-team' } },
        { scope: { moduleId: 'app' }, tags: { Tier: 'network' } },
      ]);
    });
  });

  describe('resolveTerraformOptions()', () => {
    it('should parse the terraform section, defaulting and env-resolving providers', () => {
      const definition = new YamlDefinitionService(fixture('terraform-definition.yml'));
      const terraform = definition.resolveTerraformOptions();

      expect(terraform.requiredVersion).toBe('1.6.0');
      expect(terraform.requiredProviders).toEqual({
        aws: { minVersion: '5.0.0', source: 'hashicorp/aws' },
      });
      expect(terraform.providers).toEqual([
        {
          accountId: '123456789012',
          // Absent from the definition, so the alias falls back to the account id.
          accountName: undefined,
          providerType: 'aws',
          regionId: 'us-east-1',
          // Left undefined rather than defaulted here: octo decides per provider type, so that the
          // utility providers - which accept no arguments at all - do not get a `region` written
          // onto their block. An explicit value in the definition still wins, as below.
          setRegionAttribute: undefined,
          spec: { profile: 'default' }, // env-resolved from ${env.AWS_PROFILE}
        },
        {
          accountId: '999999999999',
          accountName: 'prod',
          providerType: 'aws',
          regionId: 'us-west-2',
          setRegionAttribute: false,
          spec: {},
        },
      ]);
    });

    it('should parse a minimal terraform block with empty providers and requiredProviders', () => {
      const definition = new YamlDefinitionService(fixture('terraform-minimal-definition.yml'));
      const terraform = definition.resolveTerraformOptions();

      expect(terraform.requiredVersion).toBe('1.6.0');
      expect(terraform.requiredProviders).toEqual({});
      expect(terraform.providers).toEqual([]);
    });
  });
});
