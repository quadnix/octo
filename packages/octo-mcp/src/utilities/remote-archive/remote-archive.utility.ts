import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { ARCHIVE_DIRECTORY_NAME } from '@quadnix/octo';
import { StateFilesError, StatePhase, type StateResponseDto } from '@quadnix/octo-backend-state-management-service-sdk';
import { BackendUtility } from '../backend/backend.utility.js';
import { CredentialUtility } from '../credential/credential.utility.js';
import type { ProjectStateProvider } from '../project/project.utility.js';
import {
  RemoteArchiveDownloadError,
  RemoteArchiveListError,
  RemoteArchiveSignInError,
  RemoteArchiveUnsealedError,
} from './remote-archive.error.js';

/**
 * The number of states asked of the backend in one page.
 */
const LIST_PAGE_SIZE = 100;

/**
 * A project's remote state provider.
 */
type RemoteStateProvider = Extract<ProjectStateProvider, { type: 'RemoteStateProvider' }>;

/**
 * Reads the sealed states of a project's remote state from the backend, read-only and only when asked, as the
 * signed-in session of its environment. A downloaded state is written into the project's own
 * `<statePath>/archives/<commitId>/`, where it is an archive like any other, and never downloaded again.
 */
export class RemoteArchiveUtility {
  /**
   * Downloads the sealed state `commitId` into the project's archives folder, whole or not at all, and answers with
   * its directory; one already there is not downloaded again. `undefined` when the backend holds no such state.
   *
   * @throws {@link RemoteArchiveSignInError} When the server is not signed in to the environment.
   * @throws {@link RemoteArchiveDownloadError} When the backend refuses the download.
   * @throws {@link RemoteArchiveUnsealedError} When the backend holds the state unsealed.
   */
  static async download(stateProvider: RemoteStateProvider, commitId: string): Promise<string | undefined> {
    const archivesDirectory = join(stateProvider.statePath, ARCHIVE_DIRECTORY_NAME);
    const directory = join(archivesDirectory, commitId);
    if (existsSync(directory)) {
      return directory;
    }

    const session = await this.readSession(stateProvider);
    const client = BackendUtility.createStateManagementServiceClient(stateProvider.environment);
    let temporaryDirectory: string | undefined;
    try {
      // Ask the backend for the state and a stream of each of its files.
      const stateWithFiles = await client.downloadStateFiles(
        stateProvider.organizationId,
        stateProvider.appId,
        commitId,
        { headers: { 'x-session-id': session } },
      );
      if (stateWithFiles.state.phase !== StatePhase.Commit) {
        await Promise.all(stateWithFiles.stateFiles.map(({ content }) => content.cancel()));
        throw new RemoteArchiveUnsealedError(commitId);
      }

      // Write every file under a temporary name, and name it the state's once all of them are whole.
      await mkdir(archivesDirectory, { recursive: true });
      temporaryDirectory = await mkdtemp(join(archivesDirectory, `.${commitId}.`));
      for (const { content, filename } of stateWithFiles.stateFiles) {
        await pipeline(
          Readable.fromWeb(content as NodeReadableStream<Uint8Array>),
          createWriteStream(join(temporaryDirectory, filename)),
        );
      }
      await rename(temporaryDirectory, directory);
      return directory;
    } catch (error) {
      if (error instanceof StateFilesError && error.status === 404) {
        return undefined;
      }
      // Another server finished the same download first.
      if (existsSync(directory)) {
        return directory;
      }
      throw error instanceof StateFilesError ? new RemoteArchiveDownloadError(commitId, error.message) : error;
    } finally {
      if (temporaryDirectory) {
        await rm(temporaryDirectory, { force: true, recursive: true });
      }
    }
  }

  /**
   * Every sealed state of the app, in the backend's order, newest first, read page by page until the backend names no
   * further page.
   *
   * @throws {@link RemoteArchiveSignInError} When the server is not signed in to the environment.
   * @throws {@link RemoteArchiveListError} When the backend refuses a page.
   */
  static async listSealed(stateProvider: RemoteStateProvider): Promise<StateResponseDto[]> {
    const session = await this.readSession(stateProvider);
    const client = BackendUtility.createStateManagementServiceClient(stateProvider.environment);

    // Follow the backend's pages until none is left.
    const states: StateResponseDto[] = [];
    let exclusiveStartCommitId: string | undefined;
    do {
      const response = await client.getStates(
        stateProvider.organizationId,
        stateProvider.appId,
        exclusiveStartCommitId,
        LIST_PAGE_SIZE,
        StatePhase.Commit,
        { headers: { 'x-session-id': session } },
      );
      if (!BackendUtility.isSuccess(response)) {
        throw new RemoteArchiveListError(stateProvider.appId, BackendUtility.readErrorMessage(response));
      }
      states.push(...response.data.states);
      exclusiveStartCommitId = response.data.lastEvaluatedCommitId;
    } while (exclusiveStartCommitId);
    return states;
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
