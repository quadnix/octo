import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestDefinitionUtility } from '../test-helpers/test-definition.utility.js';
import { ProjectUtility } from './project.utility.js';

describe('ProjectUtility UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-project-'));
  });

  afterEach(async () => {
    delete process.env.OCTO_ENV_OCTO_APP_ID;
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('findInstalledPackages()', () => {
    it('should find a package hoisted above the project, and prefer the nearest copy', async () => {
      const nestedDirectory = join(projectDirectory, 'apps', 'shop');
      for (const [directory, version] of [
        [join(projectDirectory, 'node_modules', '@quadnix', 'octo'), '0.2.1'],
        [join(projectDirectory, 'node_modules', '@quadnix', 'octo-build'), '0.2.1'],
        [join(nestedDirectory, 'node_modules', '@quadnix', 'octo'), '0.2.2'],
      ]) {
        await mkdir(directory, { recursive: true });
        await writeFile(
          join(directory, 'package.json'),
          JSON.stringify({ name: directory.includes('octo-build') ? '@quadnix/octo-build' : '@quadnix/octo', version }),
        );
      }

      const packages = await ProjectUtility.findInstalledPackages(nestedDirectory);

      expect(packages.map(({ name, version }) => `${name}@${version}`)).toEqual([
        '@quadnix/octo@0.2.2',
        '@quadnix/octo-build@0.2.1',
      ]);
    });
  });

  describe('findPackagesDependingOn()', () => {
    it('should find each direct dependency depending on a package, scoped or not, and none that does not', async () => {
      await writeFile(
        join(projectDirectory, 'package.json'),
        JSON.stringify({ dependencies: { '@acme/octo-queue': '1.0.0', 'left-pad': '1.3.0', 'octo-cache': '2.0.0' } }),
      );
      for (const manifest of [
        { dependencies: { '@quadnix/octo': '~0.2.2' }, name: 'transitive-cache', version: '3.0.0' },
        { name: '@acme/octo-queue', peerDependencies: { '@quadnix/octo': '~0.2.2' }, version: '1.0.0' },
        { dependencies: { '@quadnix/octo': '~0.2.2' }, name: 'octo-cache', version: '2.0.0' },
        { name: 'left-pad', version: '1.3.0' },
      ]) {
        const directory = join(projectDirectory, 'node_modules', manifest.name);
        await mkdir(directory, { recursive: true });
        await writeFile(join(directory, 'package.json'), JSON.stringify(manifest));
      }

      const packages = await ProjectUtility.findPackagesDependingOn(projectDirectory, '@quadnix/octo');

      expect(packages.map(({ name, version }) => `${name}@${version}`)).toEqual([
        '@acme/octo-queue@1.0.0',
        'octo-cache@2.0.0',
      ]);
    });
  });

  describe('readDependencyNames()', () => {
    it('should answer none for a project with no package.json', async () => {
      expect(await ProjectUtility.readDependencyNames(projectDirectory)).toEqual([]);
    });

    it('should name every package the project depends on, in any dependency field, once', async () => {
      await writeFile(
        join(projectDirectory, 'package.json'),
        JSON.stringify({
          dependencies: { '@quadnix/octo': '~0.2.4' },
          devDependencies: { '@quadnix/octo-mcp': '~0.2.4', typescript: '~5.9.2' },
          name: 'shop',
          peerDependencies: { '@quadnix/octo': '~0.2.4' },
          version: '0.0.1',
        }),
      );

      expect(await ProjectUtility.readDependencyNames(projectDirectory)).toEqual([
        '@quadnix/octo',
        '@quadnix/octo-mcp',
        'typescript',
      ]);
    });
  });

  describe('readStateProvider()', () => {
    it('should refuse a definition file the CLI refuses, with its message', async () => {
      await writeFile(join(projectDirectory, 'octo.yaml'), 'settings: {}\n');

      await expect(ProjectUtility.readStateProvider(projectDirectory)).rejects.toThrow(
        'Definition version "undefined" must be a number!',
      );
    });

    it('should answer nothing for a directory without a definition file', async () => {
      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toBeUndefined();
    });

    it('should answer nothing for a definition file the CLI does not read', async () => {
      await writeFile(join(projectDirectory, 'octo.yml'), 'settings: {}\n');

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toBeUndefined();
    });

    it('should read the definition file OCTO_DEFINITION_FILE_PATH names', async () => {
      await mkdir(join(projectDirectory, 'infra'));
      await TestDefinitionUtility.write(join(projectDirectory, 'infra'), {
        statePath: 'state',
        type: 'LocalStateProvider',
      });
      process.env.OCTO_DEFINITION_FILE_PATH = 'infra/octo.yaml';

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toEqual({
        statePath: join(projectDirectory, 'infra', 'state'),
        type: 'LocalStateProvider',
      });

      delete process.env.OCTO_DEFINITION_FILE_PATH;
    });

    it('should read local state', async () => {
      await TestDefinitionUtility.write(projectDirectory, { statePath: 'state', type: 'LocalStateProvider' });

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toEqual({
        statePath: join(projectDirectory, 'state'),
        type: 'LocalStateProvider',
      });
    });

    it('should resolve references the way the CLI does, and name the variable the session is read from', async () => {
      await TestDefinitionUtility.write(
        projectDirectory,
        {
          appId: '${env.OCTO_APP_ID}',
          organizationId: '123456789012',
          sessionId: '${env.OCTO_SESSION}',
          statePath: '.octo',
          type: 'RemoteStateProvider',
        },
        [
          { key: 'OCTO_APP_ID', kind: 'string', value: 'shop' },
          { key: 'OCTO_SESSION', kind: 'string', value: '' },
        ],
      );
      process.env.OCTO_ENV_OCTO_APP_ID = 'shop-from-shell';

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toEqual({
        appId: 'shop-from-shell',
        environment: 'production',
        organizationId: '123456789012',
        sessionEnvironmentVariable: 'OCTO_ENV_OCTO_SESSION',
        statePath: join(projectDirectory, '.octo'),
        type: 'RemoteStateProvider',
      });
    });
  });
});
