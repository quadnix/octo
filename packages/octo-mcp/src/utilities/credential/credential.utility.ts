import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Environment } from '@quadnix-private/octo-backend-state-management-service-sdk';

/**
 * The bot session an agent signed in with, kept for one environment.
 */
export type Credential = {
  botName: string;
  expiresAt: number;
  session: string;
};

/**
 * Keeps the bot session of each environment in `octo/credentials.json` under the user's config
 * directory, readable by the user alone.
 */
export class CredentialUtility {
  static getCredentialsFilePath(): string {
    return join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'octo', 'credentials.json');
  }

  /**
   * The credential of `environment`, or `undefined` when there is none or it expired.
   */
  static async read(environment: Environment): Promise<Credential | undefined> {
    const credential = (await this.readAll())[environment];
    return credential && credential.expiresAt > Date.now() ? credential : undefined;
  }

  static async remove(environment: Environment): Promise<void> {
    const credentials = await this.readAll();
    delete credentials[environment];
    await this.writeAll(credentials);
  }

  static async write(environment: Environment, credential: Credential): Promise<void> {
    await this.writeAll({ ...(await this.readAll()), [environment]: credential });
  }

  private static async readAll(): Promise<{ [environment in Environment]?: Credential }> {
    try {
      return JSON.parse(await readFile(this.getCredentialsFilePath(), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') {
        return {};
      }
      throw error;
    }
  }

  private static async writeAll(credentials: { [environment in Environment]?: Credential }): Promise<void> {
    const filePath = this.getCredentialsFilePath();
    await mkdir(dirname(filePath), { mode: 0o700, recursive: true });
    await writeFile(filePath, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 });
    await chmod(filePath, 0o600);
  }
}
