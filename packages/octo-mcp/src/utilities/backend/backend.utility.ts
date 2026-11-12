import { createClient as createAccountServiceClient } from '@quadnix-private/octo-backend-account-service-sdk';
import {
  type Environment,
  createClient as createStateManagementServiceClient,
} from '@quadnix-private/octo-backend-state-management-service-sdk';
import axios, { type AxiosResponse } from 'axios';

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
