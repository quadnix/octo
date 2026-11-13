import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { AsyncEntry } from '@napi-rs/keyring';
import type { Environment } from '@quadnix/octo-backend-state-management-service-sdk';

/**
 * The bot session an agent signed in with, kept for one environment.
 */
export type Credential = {
  botName: string;
  expiresAt: number;
  session: string;
};

/**
 * Keeps the bot session of each environment in the OS keychain, under the service `octo`. Where the machine
 * has no keychain, it keeps them in `octo/credentials.json` under the user's config directory instead,
 * readable by the user alone.
 */
export class CredentialUtility {
  static readonly KEYCHAIN_SERVICE = 'octo';

  static getCredentialsFilePath(): string {
    return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'octo', 'credentials.json');
  }

  /**
   * The credential of `environment`, or `undefined` when there is none or it expired.
   */
  static async read(environment: Environment): Promise<Credential | undefined> {
    const entry = await this.openKeychainEntry(environment);
    const stored = await entry?.getPassword().catch(() => undefined);
    const credential = stored ? (JSON.parse(stored) as Credential) : (await this.readFile())[environment];
    return credential && credential.expiresAt > Date.now() ? credential : undefined;
  }

  static async remove(environment: Environment): Promise<void> {
    const entry = await this.openKeychainEntry(environment);
    await entry?.deleteCredential().catch(() => undefined);
    await this.removeFromFile(environment);
  }

  static async write(environment: Environment, credential: Credential): Promise<void> {
    // Keep it in the keychain, and out of the file.
    const entry = await this.openKeychainEntry(environment);
    const keptInKeychain = await entry
      ?.setPassword(JSON.stringify(credential))
      .then(() => true)
      .catch(() => false);
    if (keptInKeychain) {
      await this.removeFromFile(environment);
      return;
    }

    // Keep it in the file, where there is no keychain.
    const credentials = await this.readFile();
    await this.writeFile({ ...credentials, [environment]: credential });
  }

  /**
   * The keychain entry of `environment`, or `undefined` when this platform has no keychain library.
   */
  private static async openKeychainEntry(environment: Environment): Promise<AsyncEntry | undefined> {
    try {
      const { AsyncEntry } = await import('@napi-rs/keyring');
      return new AsyncEntry(this.KEYCHAIN_SERVICE, environment);
    } catch {
      return undefined;
    }
  }

  private static async readFile(): Promise<{ [environment in Environment]?: Credential }> {
    try {
      return JSON.parse(await readFile(this.getCredentialsFilePath(), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') {
        return {};
      }
      throw error;
    }
  }

  private static async removeFromFile(environment: Environment): Promise<void> {
    const credentials = await this.readFile();
    if (environment in credentials) {
      delete credentials[environment];
      await this.writeFile(credentials);
    }
  }

  private static async writeFile(credentials: { [environment in Environment]?: Credential }): Promise<void> {
    const filePath = this.getCredentialsFilePath();
    await mkdir(dirname(filePath), { mode: 0o700, recursive: true });
    await writeFile(filePath, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 });
    await chmod(filePath, 0o600);
  }
}
