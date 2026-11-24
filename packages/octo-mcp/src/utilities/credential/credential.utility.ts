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
 * Keeps the bot session of each environment in the OS key chain, under the service `octo`. Where the machine
 * has no key chain, it keeps them in `octo/credentials.json` under the user's config directory instead,
 * readable by the user alone.
 */
export class CredentialUtility {
  static readonly KEY_CHAIN_SERVICE = 'octo';

  /**
   * Where the credential of `environment` is kept: the OS key chain, or the credentials file; `undefined` when
   * neither holds one.
   */
  static async findStore(environment: Environment): Promise<'credentials file' | 'OS key chain' | undefined> {
    if (await this.readKeyChain(environment)) {
      return 'OS key chain';
    }
    return environment in (await this.readFile()) ? 'credentials file' : undefined;
  }

  /**
   * The file a credential is kept in where the machine has no key chain.
   */
  static getCredentialsFilePath(): string {
    return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'octo', 'credentials.json');
  }

  /**
   * The credential of `environment`, or `undefined` when there is none or it expired.
   */
  static async read(environment: Environment): Promise<Credential | undefined> {
    const stored = await this.readKeyChain(environment);
    const credential = stored ? (JSON.parse(stored) as Credential) : (await this.readFile())[environment];
    return credential && credential.expiresAt > Date.now() ? credential : undefined;
  }

  /**
   * Forgets the credential of `environment`, from the key chain and the file alike.
   */
  static async remove(environment: Environment): Promise<void> {
    const entry = await this.openKeyChainEntry(environment);
    await entry?.deleteCredential().catch(() => undefined);
    await this.removeFromFile(environment);
  }

  /**
   * Keeps the credential of `environment`, in the key chain where there is one, else in the file.
   */
  static async write(environment: Environment, credential: Credential): Promise<void> {
    // Keep it in the key chain, and out of the file.
    const entry = await this.openKeyChainEntry(environment);
    if (
      entry &&
      (await entry.setPassword(JSON.stringify(credential)).then(
        () => true,
        () => false,
      ))
    ) {
      await this.removeFromFile(environment);
      return;
    }

    // Keep it in the file, where there is no key chain.
    const credentials = await this.readFile();
    await this.writeFile({ ...credentials, [environment]: credential });
  }

  /**
   * The key chain entry of `environment`, or `undefined` when this platform has no key chain library.
   */
  private static async openKeyChainEntry(environment: Environment): Promise<AsyncEntry | undefined> {
    try {
      const { AsyncEntry } = await import('@napi-rs/keyring');
      return new AsyncEntry(this.KEY_CHAIN_SERVICE, environment);
    } catch {
      return undefined;
    }
  }

  /**
   * Every credential the file keeps, by environment; none when there is no file.
   */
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

  /**
   * What the key chain keeps for `environment`, as written; `undefined` when it keeps nothing or there is no key chain.
   */
  private static async readKeyChain(environment: Environment): Promise<string | undefined> {
    const entry = await this.openKeyChainEntry(environment);
    return (await entry?.getPassword().catch(() => undefined)) ?? undefined;
  }

  /**
   * Removes the credential of `environment` from the file, when it holds one.
   */
  private static async removeFromFile(environment: Environment): Promise<void> {
    const credentials = await this.readFile();
    if (environment in credentials) {
      delete credentials[environment];
      await this.writeFile(credentials);
    }
  }

  /**
   * Writes the file, readable by the user alone.
   */
  private static async writeFile(credentials: { [environment in Environment]?: Credential }): Promise<void> {
    const filePath = this.getCredentialsFilePath();
    await mkdir(dirname(filePath), { mode: 0o700, recursive: true });
    await writeFile(filePath, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 });
    await chmod(filePath, 0o600);
  }
}
