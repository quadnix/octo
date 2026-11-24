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
 * The backend refused to list the app's sealed states.
 *
 * @throws When the backend refuses to list the app's states.
 */
export class RemoteArchiveListError extends RemoteArchiveError {
  /**
   * @param appId The app whose states were listed.
   * @param reason The backend's message.
   */
  constructor(
    readonly appId: string,
    reason: string,
  ) {
    super(`Cannot list the states of the app (${reason})!`);

    Object.setPrototypeOf(this, RemoteArchiveListError.prototype);
  }
}

/**
 * The backend refused to download a sealed state, or failed while sending it.
 *
 * @throws When the backend refuses to download a state, or a file of it does not arrive whole.
 */
export class RemoteArchiveDownloadError extends RemoteArchiveError {
  /**
   * @param commitId The commit whose state was downloaded.
   * @param reason The backend's message.
   */
  constructor(
    readonly commitId: string,
    reason: string,
  ) {
    super(`Cannot download the state "${commitId}" (${reason})!`);

    Object.setPrototypeOf(this, RemoteArchiveDownloadError.prototype);
  }
}

/**
 * The backend holds the state, but it is not sealed.
 *
 * @throws When the state a commit names is still open.
 */
export class RemoteArchiveUnsealedError extends RemoteArchiveError {
  /**
   * @param commitId The commit whose state is not sealed.
   */
  constructor(readonly commitId: string) {
    super(`State "${commitId}" is not sealed yet!`);

    Object.setPrototypeOf(this, RemoteArchiveUnsealedError.prototype);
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
