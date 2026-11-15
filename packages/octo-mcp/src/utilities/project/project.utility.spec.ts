import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectUtility } from './project.utility.js';

const REMOTE_DEFINITION = `
env:
  - key: OCTO_APP_ID
    kind: string
    value: shop
  - key: OCTO_SESSION
    kind: string
    value: ''
settings:
  stateProvider:
    type: RemoteStateProvider
    appId: '\${env.OCTO_APP_ID}'
    environment: local
    organizationId: '123456789012'
    sessionId: '\${env.OCTO_SESSION}'
    statePath: .octo
`;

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

  describe('readStateProvider()', () => {
    it('should answer nothing for a directory without a definition file', async () => {
      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toBeUndefined();
    });

    it('should answer nothing for a definition file the CLI does not read', async () => {
      await writeFile(join(projectDirectory, 'octo.yml'), 'settings: {}\n');

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toBeUndefined();
    });

    it('should read the definition file OCTO_DEFINITION_FILE_PATH names', async () => {
      await writeFile(join(projectDirectory, 'infra.yaml'), 'settings: {}\n');
      process.env.OCTO_DEFINITION_FILE_PATH = 'infra.yaml';

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toEqual({
        statePath: join(projectDirectory, '.octo'),
        type: 'LocalStateProvider',
      });

      delete process.env.OCTO_DEFINITION_FILE_PATH;
    });

    it('should read local state', async () => {
      await writeFile(
        join(projectDirectory, 'octo.yaml'),
        'settings:\n  stateProvider:\n    type: LocalStateProvider\n    statePath: state\n',
      );

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toEqual({
        statePath: join(projectDirectory, 'state'),
        type: 'LocalStateProvider',
      });
    });

    it('should resolve references the way the CLI does, and name the key the session is read from', async () => {
      await writeFile(join(projectDirectory, 'octo.yaml'), REMOTE_DEFINITION);
      process.env.OCTO_ENV_OCTO_APP_ID = 'shop-from-shell';

      await expect(ProjectUtility.readStateProvider(projectDirectory)).resolves.toEqual({
        appId: 'shop-from-shell',
        environment: 'local',
        organizationId: '123456789012',
        sessionEnvironmentKey: 'OCTO_SESSION',
        statePath: join(projectDirectory, '.octo'),
        type: 'RemoteStateProvider',
      });
    });
  });
});
