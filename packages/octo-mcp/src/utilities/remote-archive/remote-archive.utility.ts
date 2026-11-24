import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { StateFilesError, StatePhase, type StateResponseDto } from '@quadnix/octo-backend-state-management-service-sdk';
import { BackendUtility } from '../backend/backend.utility.js';
import { CredentialUtility } from '../credential/credential.utility.js';
import type { ProjectStateProvider } from '../project/project.utility.js';
import { RemoteArchiveReadError, RemoteArchiveSignInError } from './remote-archive.error.js';

/**
 * A project's remote state provider.
 */
type RemoteStateProvider = Extract<ProjectStateProvider, { type: 'RemoteStateProvider' }>;

/**
 * Reads the sealed states of a project's remote state from the backend, read-only and only when asked, as the
 * signed-in session of its environment. A downloaded state is kept in a cache outside the project, under
 * `${XDG_CACHE_HOME || ~/.cache}/octo/<environment>/<organizationId>/<appId>/<commitId>/`, and never downloaded again.
 */
export class RemoteArchiveUtility {
  /**
   * Downloads the sealed state `commitId` into the cache, whole or not at all, and answers with its directory; one
   * already in the cache is not downloaded again. `undefined` when the backend holds no such state.
   *
   * @throws {@link RemoteArchiveSignInError} When the server is not signed in to the environment.
   * @throws {@link RemoteArchiveReadError} When the backend refuses the download, or holds the state unsealed.
   */
  static async download(stateProvider: RemoteStateProvider, commitId: string): Promise<string | undefined> {
    const directory = this.getCacheDirectory(stateProvider, commitId);
    if ((await this.listCached(stateProvider)).includes(commitId)) {
      return directory;
    }

    // Ask the backend for the state and a stream of each of its files.
    const session = await this.readSession(stateProvider);
    const client = BackendUtility.createStateManagementServiceClient(stateProvider.environment);
    let stateWithFiles: Awaited<ReturnType<typeof client.downloadStateFiles>>;
    try {
      stateWithFiles = await client.downloadStateFiles(stateProvider.organizationId, stateProvider.appId, commitId, {
        headers: { 'x-session-id': session },
      });
    } catch (error) {
      if (error instanceof StateFilesError && error.status === 404) {
        return undefined;
      }
      if (error instanceof StateFilesError) {
        throw new RemoteArchiveReadError(`Cannot read the app's state "${commitId}": ${error.message}`);
      }
      throw error;
    }
    if (stateWithFiles.state.phase !== StatePhase.Commit) {
      await Promise.all(stateWithFiles.stateFiles.map(({ content }) => content.cancel()));
      throw new RemoteArchiveReadError(`State "${commitId}" is not sealed yet!`);
    }

    // Write every file under a temporary name, and name it the state's once all of them are whole.
    await mkdir(this.getAppCacheDirectory(stateProvider), { recursive: true });
    const temporaryDirectory = await mkdtemp(join(this.getAppCacheDirectory(stateProvider), `.${commitId}.`));
    try {
      for (const { content, filename } of stateWithFiles.stateFiles) {
        await pipeline(
          Readable.fromWeb(content as NodeReadableStream<Uint8Array>),
          createWriteStream(join(temporaryDirectory, filename)),
        );
      }
      await rename(temporaryDirectory, directory);
    } catch (error) {
      await rm(temporaryDirectory, { force: true, recursive: true });
      // Another server finished the same download first.
      if ((await this.listCached(stateProvider)).includes(commitId)) {
        return directory;
      }
      if (error instanceof StateFilesError) {
        throw new RemoteArchiveReadError(`Cannot read the app's state "${commitId}": ${error.message}`);
      }
      throw error;
    }
    return directory;
  }

  /**
   * The directory of the cache that holds the sealed state `commitId` of the app, downloaded or not.
   */
  static getCacheDirectory(stateProvider: RemoteStateProvider, commitId: string): string {
    return join(this.getAppCacheDirectory(stateProvider), commitId);
  }

  /**
   * The commit id of every sealed state of the app the cache holds.
   */
  static async listCached(stateProvider: RemoteStateProvider): Promise<string[]> {
    try {
      const entries = await readdir(this.getAppCacheDirectory(stateProvider), { withFileTypes: true });
      return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map(({ name }) => name);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  /**
   * Every sealed state the backend holds of the app, in the backend's order, newest first, page after page.
   *
   * @throws {@link RemoteArchiveSignInError} When the server is not signed in to the environment.
   * @throws {@link RemoteArchiveReadError} When the backend refuses a page.
   */
  static async listSealed(stateProvider: RemoteStateProvider): Promise<StateResponseDto[]> {
    const session = await this.readSession(stateProvider);
    const client = BackendUtility.createStateManagementServiceClient(stateProvider.environment);

    const states: StateResponseDto[] = [];
    let exclusiveStartCommitId: string | undefined;
    do {
      const response = await client.getStates(
        stateProvider.organizationId,
        stateProvider.appId,
        exclusiveStartCommitId,
        undefined,
        StatePhase.Commit,
        { headers: { 'x-session-id': session } },
      );
      if (!BackendUtility.isSuccess(response)) {
        throw new RemoteArchiveReadError(`Cannot read the app's states: ${BackendUtility.readErrorMessage(response)}`);
      }
      states.push(...response.data.states);
      exclusiveStartCommitId = response.data.lastEvaluatedCommitId;
    } while (exclusiveStartCommitId);
    return states;
  }

  /**
   * The directory of the cache that holds the app's sealed states.
   */
  private static getAppCacheDirectory({ appId, environment, organizationId }: RemoteStateProvider): string {
    const cacheHome = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
    return join(cacheHome, 'octo', environment, organizationId, appId);
  }

  /**
   * The session the server signed in to the environment with.
   *
   * @throws {@link RemoteArchiveSignInError} When there is none.
   */
  private static async readSession({ environment }: RemoteStateProvider): Promise<string> {
    const credential = await CredentialUtility.read(environment);
    if (!credential) {
      throw new RemoteArchiveSignInError(environment);
    }
    return credential.session;
  }
}
