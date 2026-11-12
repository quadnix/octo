import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CredentialUtility } from './credential.utility.js';

describe('CredentialUtility UT', () => {
  let configDirectory: string;

  beforeEach(async () => {
    configDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-config-'));
    process.env.XDG_CONFIG_HOME = configDirectory;
  });

  afterEach(async () => {
    delete process.env.XDG_CONFIG_HOME;
    await rm(configDirectory, { force: true, recursive: true });
  });

  describe('read()', () => {
    it('should answer nothing for an expired credential', async () => {
      await CredentialUtility.write('production', { botName: 'agent', expiresAt: Date.now() - 1, session: 'a.b.c' });

      await expect(CredentialUtility.read('production')).resolves.toBeUndefined();
    });

    it('should read the credential of each environment apart', async () => {
      const credential = { botName: 'agent', expiresAt: Date.now() + 60_000, session: 'a.b.c' };
      await CredentialUtility.write('local', credential);

      await expect(CredentialUtility.read('local')).resolves.toEqual(credential);
      await expect(CredentialUtility.read('production')).resolves.toBeUndefined();
    });
  });

  describe('remove()', () => {
    it('should forget the credential of one environment', async () => {
      const credential = { botName: 'agent', expiresAt: Date.now() + 60_000, session: 'a.b.c' };
      await CredentialUtility.write('local', credential);
      await CredentialUtility.write('production', credential);

      await CredentialUtility.remove('local');

      await expect(CredentialUtility.read('local')).resolves.toBeUndefined();
      await expect(CredentialUtility.read('production')).resolves.toEqual(credential);
    });
  });

  describe('write()', () => {
    it('should keep the file readable by the user alone', async () => {
      await CredentialUtility.write('local', { botName: 'agent', expiresAt: Date.now() + 60_000, session: 'a.b.c' });

      expect((await stat(CredentialUtility.getCredentialsFilePath())).mode & 0o777).toBe(0o600);
    });
  });
});
