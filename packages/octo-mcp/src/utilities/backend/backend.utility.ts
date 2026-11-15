import { createClient as createAccountServiceClient } from '@quadnix/octo-backend-account-service-sdk';
import {
  type Environment,
  createClient as createStateManagementServiceClient,
} from '@quadnix/octo-backend-state-management-service-sdk';
import axios, { type AxiosResponse } from 'axios';
import { AnswerUtility } from '../answer/answer.utility.js';
import { CredentialUtility } from '../credential/credential.utility.js';
import type { ProjectStateProvider } from '../project/project.utility.js';

/**
 * Where each environment of Octo is reached: its backend, through the SDKs, and its web app.
 */
export class BackendUtility {
  static readonly WEB_APP_URLS: { [environment in Environment]: string } = {
    local: 'http://localhost:5173/ui/',
    production: 'https://octo.quadnix.com/ui/',
  };

  /**
   * A client of the account service that answers every status rather than throwing.
   */
  static createAccountServiceClient(environment: Environment): ReturnType<typeof createAccountServiceClient> {
    return createAccountServiceClient({ axios: axios.create({ validateStatus: () => true }), env: environment });
  }

  /**
   * A client of the state management service that answers every status rather than throwing.
   */
  static createStateManagementServiceClient(
    environment: Environment,
  ): ReturnType<typeof createStateManagementServiceClient> {
    return createStateManagementServiceClient({
      axios: axios.create({ validateStatus: () => true }),
      env: environment,
    });
  }

  /**
   * Who holds the app's lock, as one line, for remote state this machine is signed in to.
   */
  static async describeLock(stateProvider: ProjectStateProvider): Promise<string> {
    if (stateProvider.type !== 'RemoteStateProvider') {
      return 'State is local, so no lock is shared.';
    }
    const credential = await CredentialUtility.read(stateProvider.environment);
    if (!credential) {
      return 'Sign in to read who holds the lock.';
    }

    const client = this.createStateManagementServiceClient(stateProvider.environment);
    const response = await client.getAppLocks(stateProvider.organizationId, stateProvider.appId, {
      headers: { 'x-session-id': credential.session },
    });
    if (!this.isSuccess(response)) {
      return `Cannot read the lock: ${this.readErrorMessage(response)}`;
    }
    const [lock] = response.data.locks;
    return lock
      ? `The app is locked with lock ID "${lock.lockId}", taken by "${lock.context}" at ` +
          `${AnswerUtility.formatInstant(lock.takenAt)}.`
      : 'The app is not locked.';
  }

  /**
   * Whether the backend answered with a 2xx status.
   */
  static isSuccess(response: AxiosResponse<unknown>): boolean {
    return response.status >= 200 && response.status <= 299;
  }

  /**
   * What a refused request said went wrong, as one line.
   */
  static readErrorMessage(response: AxiosResponse<unknown>): string {
    const message = (response.data as { message?: string | string[] } | undefined)?.message;
    const line = Array.isArray(message) ? message.join(', ') : message;
    return line || `${response.status} ${response.statusText}`;
  }
}
