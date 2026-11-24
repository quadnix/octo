import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jest } from '@jest/globals';

const keychain = new Map<string, string>();
let hasKeychain = true;

/**
 * A keychain entry kept in `keychain`, which fails as a machine with no keychain does when `hasKeychain` is off.
 */
class FakeAsyncEntry {
  private readonly key: string;

  constructor(service: string, username: string) {
    this.key = `${service}/${username}`;
  }

  async deleteCredential(): Promise<boolean> {
    this.assertKeychain();
    return keychain.delete(this.key);
  }

  async getPassword(): Promise<string | null> {
    this.assertKeychain();
    return keychain.get(this.key) ?? null;
  }

  async setPassword(password: string): Promise<void> {
    this.assertKeychain();
    keychain.set(this.key, password);
  }

  private assertKeychain(): void {
    if (!hasKeychain) {
      throw new Error('Platform secure storage failure!');
    }
  }
}

jest.unstable_mockModule('@napi-rs/keyring', () => ({ AsyncEntry: FakeAsyncEntry }));
const { CredentialUtility } = await import('./credential.utility.js');

describe('CredentialUtility UT', () => {
  let configDirectory: string;

  beforeEach(async () => {
    configDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-config-'));
    process.env.XDG_CONFIG_HOME = configDirectory;
    keychain.clear();
    hasKeychain = true;
  });

  afterEach(async () => {
    delete process.env.XDG_CONFIG_HOME;
    await rm(configDirectory, { force: true, recursive: true });
  });

  describe('findStore()', () => {
    it('should answer nothing where no credential is kept', async () => {
      await expect(CredentialUtility.findStore('local')).resolves.toBeUndefined();
    });

    it('should name the keychain where it holds the credential', async () => {
      await CredentialUtility.write('local', { botName: 'agent', expiresAt: Date.now() + 60_000, session: 'a.b.c' });

      await expect(CredentialUtility.findStore('local')).resolves.toBe('OS key chain');
    });

    it('should name the credentials file where there is no keychain', async () => {
      hasKeychain = false;
      await CredentialUtility.write('local', { botName: 'agent', expiresAt: Date.now() + 60_000, session: 'a.b.c' });

      await expect(CredentialUtility.findStore('local')).resolves.toBe('credentials file');
    });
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
    it('should keep the credential in the keychain, and out of the file', async () => {
      const credential = { botName: 'agent', expiresAt: Date.now() + 60_000, session: 'a.b.c' };
      hasKeychain = false;
      await CredentialUtility.write('local', credential);
      hasKeychain = true;

      await CredentialUtility.write('local', credential);

      expect(JSON.parse(keychain.get('octo/local')!)).toEqual(credential);
      expect(JSON.parse(await readFile(CredentialUtility.getCredentialsFilePath(), 'utf8'))).toEqual({});
    });

    it('should keep the credential in a file readable by the user alone, where there is no keychain', async () => {
      const credential = { botName: 'agent', expiresAt: Date.now() + 60_000, session: 'a.b.c' };
      hasKeychain = false;

      await CredentialUtility.write('local', credential);

      expect((await stat(CredentialUtility.getCredentialsFilePath())).mode & 0o777).toBe(0o600);
      await expect(CredentialUtility.read('local')).resolves.toEqual(credential);
    });
  });
});
