import type { Environment } from '@quadnix/octo-backend-state-management-service-sdk';

/**
 * A sealed state of remote state that could not be listed or read from the backend. Never thrown itself.
 */
export class RemoteArchiveError extends Error {
  /**
   * @param message The error message.
   */
  constructor(message: string) {
    super(message);

    Object.setPrototypeOf(this, RemoteArchiveError.prototype);
  }
}

/**
 * The backend refused to list or download the app's sealed states.
 *
 * @throws When the backend refuses to list the app's states.
 *
 * @throws When the backend refuses to download a state, or holds it unsealed.
 */
export class RemoteArchiveReadError extends RemoteArchiveError {
  /**
   * @param message The error message.
   */
  constructor(message: string) {
    super(message);

    Object.setPrototypeOf(this, RemoteArchiveReadError.prototype);
  }
}

/**
 * The server holds no session for the environment of the project's remote state.
 *
 * @throws When the server is not signed in to the environment the project's state lives in.
 */
export class RemoteArchiveSignInError extends RemoteArchiveError {
  /**
   * @param environment The environment the server is not signed in to.
   */
  constructor(readonly environment: Environment) {
    super(`Not signed in to Octo (${environment})! Call \`sign_in\` first.`);

    Object.setPrototypeOf(this, RemoteArchiveSignInError.prototype);
  }
}
