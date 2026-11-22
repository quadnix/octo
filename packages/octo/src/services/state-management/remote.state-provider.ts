import { createWriteStream, openAsBlob } from 'node:fs';
import { link, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import {
  type AppLockResponseDto,
  type Environment,
  StateFilesError,
  type StateResponseDto,
  type StateWithFiles,
  createClient,
} from '@quadnix/octo-backend-state-management-service-sdk';
import axios, { type AxiosResponse } from 'axios';
import { AppLockError, TransactionError } from '../../errors/index.js';
import { FileUtility } from '../../utilities/file/file.utility.js';
import { LocalStateProvider } from './local.state-provider.js';
import {
  type IStateProvider,
  JOURNAL_STATE_FILE_NAME_PREFIX,
  STATE_FILE_EXTENSIONS,
} from './state-provider.interface.js';

const APP_LOCK_SCOPE = ['app'];
const LOCK_FILE_NAME = 'remote-state.lock';
const STATE_FILE_NAME_MAX_LENGTH = 255;
const STATE_FILE_NAME_PATTERN = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
const UPLOAD_LOCK_FILE_NAME = 'remote-state-upload.lock';
const UPLOAD_LOCK_RETRY_IN_MS = 50;

type StateManagementServiceClient = ReturnType<typeof createClient>;

/**
 * The provider's lock file, `remote-state.lock`, beside the state files. It is never uploaded.
 *
 * `refreshedCommitId` is the sealed record `refreshState` last brought the directory to. `run` is
 * the run the directory belongs to while one is open, with the SHA-256 of every file its record
 * holds. Written by `refreshState`, completed by `lockApp`, deleted by `unlockApp`.
 */
interface RemoteStateLockFile {
  refreshedCommitId?: string;
  run?: { commitId: string; lockId: string; stateFiles: { [stateFileName: string]: string } };
}

/**
 * Keeps state in Octo's managed backend, so a team shares one store and no machine holds the only copy.
 *
 * A run reads and writes a state directory on disk through {@link LocalStateProvider}, which archives
 * each run there when its lock is released, and the backend is kept in step with it:
 *
 * - {@link RemoteStateProvider.refreshState} brings the directory up to the newest sealed state, and
 *   is what `octo generate` plans against.
 * - {@link RemoteStateProvider.lockApp} opens a new record for the run, refusing when the newest
 *   sealed state has moved since the directory was refreshed.
 * - Every write under the lock lands in the directory and in the run's record before it returns, so
 *   a run that dies leaves a record somebody can finish from another machine.
 * - {@link RemoteStateProvider.unlockApp} seals the record and releases the lock.
 *
 * Two files of the provider's own sit beside the state files and are never uploaded:
 * `remote-state.lock` records the run the directory belongs to and is deleted when the lock is
 * released, and `remote-state-upload.lock` makes the octo processes of one machine write to the
 * backend one at a time and is deleted after every write.
 *
 * @example
 * ```ts
 * await octo.initialize(
 *   new RemoteStateProvider({
 *     appId: 'my-app',
 *     localStateDirectoryPath: './.octo',
 *     organizationId: 'my-organization',
 *     sessionId: process.env.OCTO_SESSION!,
 *   }),
 * );
 * ```
 *
 * @group Services/State Management
 *
 * @see Techniques for [State Providers](/docs/techniques/state-providers).
 */
export class RemoteStateProvider implements IStateProvider {
  /**
   * The backend state is kept in when the constructor's `environment` names none.
   */
  static readonly DEFAULT_ENVIRONMENT: Environment = 'production';

  private readonly appId: string;

  private readonly client: StateManagementServiceClient;

  private readonly localStateDirectoryPath: string;

  private readonly localStateProvider: LocalStateProvider;

  private readonly lockContext: string;

  private readonly organizationId: string;

  private readonly sessionId: string;

  /**
   * @param options `organizationId` and `appId` name the app whose state this is, and `sessionId`
   * is the session the run acts as. `environment` is the backend the state is kept in,
   * {@link RemoteStateProvider.DEFAULT_ENVIRONMENT} unless named. `localStateDirectoryPath` is the
   * directory state files are written into. `lockContext` is what a blocked run is shown about the
   * holder.
   */
  constructor(options: {
    appId: string;
    environment?: Environment;
    localStateDirectoryPath: string;
    lockContext?: string;
    organizationId: string;
    sessionId: string;
  }) {
    this.appId = options.appId;
    this.client = createClient({
      axios: axios.create({ validateStatus: () => true }),
      env: options.environment ?? RemoteStateProvider.DEFAULT_ENVIRONMENT,
    });
    this.localStateDirectoryPath = resolve(options.localStateDirectoryPath);
    this.localStateProvider = new LocalStateProvider(options.localStateDirectoryPath);
    this.lockContext = options.lockContext ?? `octo on ${hostname()}`;
    this.organizationId = options.organizationId;
    this.sessionId = options.sessionId;
  }

  /**
   * The id of the lock currently held, or `undefined` when the app is unlocked.
   */
  async getAppLock(): Promise<string | undefined> {
    const locks = await this.readAppLocks();
    return locks[0]?.lockId;
  }

  /**
   * Reads state files from the newest sealed state, bringing the directory up to it first, and holding
   * the upload lock throughout so that nothing replaces the directory between the reads.
   */
  async getSealedStates(stateFileNames: string[]): Promise<(Buffer | undefined)[]> {
    return this.withUploadLock(async () => {
      await this.refreshDirectory();
      return this.localStateProvider.readStates(stateFileNames);
    });
  }

  /**
   * Reads a state file.
   *
   * @throws {@link TransactionError} With the message `No state found!` when the file does not exist.
   */
  async getState(stateFileName: string): Promise<Buffer> {
    return this.localStateProvider.getState(stateFileName);
  }

  /**
   * A new path beside the state files. See {@link LocalStateProvider.getTemporaryFilePath}.
   */
  async getTemporaryFilePath(name: string): Promise<string> {
    return this.localStateProvider.getTemporaryFilePath(name);
  }

  /**
   * Whether `lockId` is the lock currently held.
   *
   * @throws {@link TransactionError} With the message `Invalid lock ID!` when a different lock is held,
   * and when `lockId` is held but was neither taken nor resumed in this state directory.
   */
  async isAppLocked(lockId: string): Promise<boolean> {
    const locks = await this.readAppLocks();

    if (locks.some((lock) => lock.lockId === lockId)) {
      const lockFile = await this.readLockFile();
      if (lockFile.run?.lockId !== lockId) {
        throw new TransactionError(
          `Invalid lock ID! Lock "${lockId}" was not taken in this state directory. Resume it here first.`,
        );
      }
      return true;
    }
    if (locks.length > 0) {
      throw new TransactionError('Invalid lock ID!');
    }

    return false;
  }

  /**
   * The names of the state files whose name starts with `prefix`.
   */
  async listStates(prefix: string): Promise<string[]> {
    return this.localStateProvider.listStates(prefix);
  }

  /**
   * Takes the app lock and opens the run's record with everything the state directory holds.
   *
   * With `lockId`, resumes the run already holding that lock instead - from any machine, as the
   * account that took it or an organization administrator. The state directory is replaced with
   * what that run wrote so far, its journal included, keeping this machine's journal files, which join
   * the record, and every write after lands in its record. A run that wrote nothing is resumed from the
   * newest sealed state, without that state's journal.
   *
   * @throws {@link AppLockError} When a lock is held, naming the id that holds it. When the newest
   * sealed state moved since {@link RemoteStateProvider.refreshState} last ran. When `lockId` is
   * given and is not held.
   */
  async lockApp(lock: Parameters<IStateProvider['lockApp']>[0]): ReturnType<IStateProvider['lockApp']> {
    if ('lockId' in lock) {
      return this.resumeAppLock(lock.lockId);
    }

    return this.withUploadLock(async () => {
      const lockFile = await this.readLockFile();

      // Take the lock.
      const response = await this.call(() =>
        this.client.createAppLock(
          this.organizationId,
          this.appId,
          { commitId: lock.commitId, context: this.lockContext, scope: APP_LOCK_SCOPE },
          this.requestOptions(),
        ),
      );
      if (!this.isSuccess(response)) {
        const message = this.readErrorMessage(response);
        const [holder] = response.status === 409 ? await this.readAppLocks() : [];
        if (holder) {
          const heldFor = this.describeAge(holder.takenAt);
          throw new AppLockError(
            `App already locked with lock ID "${holder.lockId}", taken by "${holder.context}"` +
              `${heldFor ? `, held for ${heldFor}` : ''}!`,
            {
              holder: {
                commitId: holder.commitId,
                context: holder.context,
                lockId: holder.lockId,
                takenAt: holder.takenAt,
              },
              reason: 'held',
            },
          );
        }
        throw new TransactionError(`Failed to lock the app: ${message}`);
      }
      const taken = response.data;

      // Refuse a run on a state that moved since the directory was refreshed, and open its record.
      // Nothing is sealed by releasing a lock whose record was never written.
      try {
        const newestState = await this.readNewestState();
        if (newestState?.commitId !== lockFile.refreshedCommitId || (newestState && newestState.phase !== 'commit')) {
          throw new AppLockError('App state moved since it was last refreshed! Run "octo generate" again!', {
            newestCommitId: newestState?.commitId,
            reason: 'state-moved',
            refreshedCommitId: lockFile.refreshedCommitId,
          });
        }

        const run = { commitId: taken.commitId, lockId: taken.lockId, stateFiles: {} };
        run.stateFiles = await this.writeRunState(run);
        await this.writeLockFile({ refreshedCommitId: lockFile.refreshedCommitId, run });
      } catch (error) {
        await this.releaseAppLock(taken.lockId).catch(() => undefined);
        throw error;
      }

      return { commitId: taken.commitId, lockId: taken.lockId };
    });
  }

  /**
   * Brings the state directory up to the newest sealed state, which is what a run plans against.
   *
   * A directory an open run is still writing is left alone. A directory the backend holds nothing
   * for is left alone too: that is a first run, or a project arriving from another provider, and the
   * files on disk are the only copy there is. Journal files are neither replaced nor taken.
   */
  async refreshState(): Promise<{ commitId?: string; previousCommitId?: string; replaced: boolean }> {
    return this.withUploadLock(() => this.refreshDirectory());
  }

  /**
   * Writes state files, deleting each one given no `data`, and then writes the run's record once for
   * all of them when a run is open.
   *
   * @throws {@link TransactionError} When the backend would refuse a file's name, before anything is
   * written. When the backend refuses the write, which is where the limits it holds the app to apply.
   */
  async saveStates(stateFiles: Parameters<IStateProvider['saveStates']>[0]): Promise<void> {
    // Refuse the whole change before any of it lands on disk.
    for (const stateFile of stateFiles) {
      const { stateFileName } = stateFile;
      if ('data' in stateFile && stateFile.data === undefined) {
        continue;
      }

      if (
        stateFileName.length > STATE_FILE_NAME_MAX_LENGTH ||
        !STATE_FILE_NAME_PATTERN.test(stateFileName) ||
        !STATE_FILE_EXTENSIONS.includes(extname(stateFileName))
      ) {
        throw new TransactionError(`State file name "${stateFileName}" is not accepted by the remote state!`);
      }
    }

    // Write the directory, then the run's record once.
    await this.localStateProvider.saveStates(stateFiles);
    if (stateFiles.length > 0) {
      await this.pushRun();
    }
  }

  /**
   * Writes the directory into the run's record, seals it, and releases the app lock, then archives the
   * directory with {@link LocalStateProvider.archiveState} when it holds that run. Unlocking an app that
   * is not locked is not an error.
   *
   * A write that failed earlier left the directory ahead of the record, so the record is written once
   * more before it is sealed: a sealed record is what every machine plans against next. The archive is
   * this machine's history, so a failure to write it is reported on stderr rather than thrown.
   *
   * @throws {@link TransactionError} With the message `Invalid lock ID!` when a different lock is held.
   * When the directory cannot be written into the record, keeping the lock held.
   */
  async unlockApp(lockId: string): Promise<void> {
    const sealedCommitId = await this.withUploadLock(async () => {
      const lockFile = await this.readLockFile();
      const run = lockFile.run?.lockId === lockId ? lockFile.run : undefined;
      const heldLock = (await this.readAppLocks()).find((lock) => lock.lockId === lockId);

      // Bring the record up to the directory, when this directory's run still holds the lock.
      if (run && heldLock) {
        await this.writeRunState(run);
      }

      const released = await this.releaseAppLock(lockId);
      if (!released && (await this.readAppLocks()).length > 0) {
        throw new TransactionError('Invalid lock ID!');
      }

      // Drop the lock file of the run this directory belonged to.
      if (run) {
        await this.deleteLockFile();
      }
      return released && run ? heldLock?.commitId : undefined;
    });
    if (!sealedCommitId) {
      return;
    }

    try {
      await this.localStateProvider.archiveState(sealedCommitId);
    } catch (error) {
      process.stderr.write(
        `Failed to archive the state of commit "${sealedCommitId}": ${error?.message ?? String(error)}\n`,
      );
    }
  }

  /**
   * Sends one request, and turns a backend that could not be reached into a `TransactionError`. A
   * response is answered whatever its status, so the caller decides what a refusal means.
   */
  private async call<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (error) {
      if (error instanceof StateFilesError || error instanceof TransactionError) {
        throw error;
      }
      throw new TransactionError(`Cannot reach the state management service: ${error?.message ?? String(error)}!`);
    }
  }

  /**
   * Deletes the lock file. Deleting one that is not there is not an error.
   */
  private async deleteLockFile(): Promise<void> {
    await this.localStateProvider.saveStates([{ data: undefined, stateFileName: LOCK_FILE_NAME }]);
  }

  /**
   * How long the lock has been held, as a short readable span. Undefined when the recorded time
   * cannot be read as one, so a broken value is left out rather than reported as a negative age.
   */
  private describeAge(takenAt: number): string | undefined {
    const heldForMs = Date.now() - takenAt;
    if (!Number.isFinite(heldForMs) || heldForMs < 0) {
      return undefined;
    }

    const seconds = Math.floor(heldForMs / 1000);
    if (seconds < 60) {
      return `${seconds}s`;
    }
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) {
      return `${minutes}m`;
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return `${hours}h ${minutes % 60}m`;
    }

    return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  }

  /**
   * Whether the backend answered with a 2xx status.
   */
  private isSuccess<T>(response: AxiosResponse<T>): boolean {
    return response.status >= 200 && response.status <= 299;
  }

  /**
   * Writes the directory into the run's record, when this directory belongs to an open run.
   */
  private async pushRun(): Promise<void> {
    if (!(await this.readLockFile()).run) {
      return;
    }

    await this.withUploadLock(async () => {
      const lockFile = await this.readLockFile();
      if (lockFile.run) {
        lockFile.run.stateFiles = await this.writeRunState(lockFile.run);
        await this.writeLockFile(lockFile);
      }
    });
  }

  /**
   * Every lock the backend holds on this app, oldest first.
   */
  private async readAppLocks(): Promise<AppLockResponseDto[]> {
    const response = await this.call(() =>
      this.client.getAppLocks(this.organizationId, this.appId, this.requestOptions()),
    );
    if (!this.isSuccess(response)) {
      throw new TransactionError(`Failed to read the app lock: ${this.readErrorMessage(response)}`);
    }

    return response.data.locks;
  }

  /**
   * What a refused request said went wrong, as one line. A refusal that answers a list, as a failed
   * validation does, is read as a sentence.
   */
  private readErrorMessage(response: AxiosResponse<unknown>): string {
    const message = (response.data as { message?: string | string[] } | undefined)?.message;
    const line = Array.isArray(message) ? message.join(', ') : message;
    return line || `${response.status} ${response.statusText}`;
  }

  /**
   * The lock file. Empty when there is none.
   */
  private async readLockFile(): Promise<RemoteStateLockFile> {
    try {
      return JSON.parse(await readFile(join(this.localStateDirectoryPath, LOCK_FILE_NAME), 'utf-8'));
    } catch (error) {
      if (error.code === 'ENOENT') {
        return {};
      }
      throw error;
    }
  }

  /**
   * The newest record the app holds, sealed or not, or `undefined` when it holds none.
   *
   * One run holds the whole app at a time, so records are opened in the order they are sealed.
   */
  private async readNewestState(): Promise<StateResponseDto | undefined> {
    const response = await this.call(() =>
      this.client.getStates(this.organizationId, this.appId, undefined, 1, undefined, this.requestOptions()),
    );
    if (!this.isSuccess(response)) {
      throw new TransactionError(`Failed to read the app state: ${this.readErrorMessage(response)}`);
    }

    return response.data.states[0];
  }

  /**
   * A state and a stream of every file it holds, or `undefined` when the backend holds no such state.
   */
  private async readStateFiles(request: () => Promise<StateWithFiles>): Promise<StateWithFiles | undefined> {
    try {
      return await this.call(request);
    } catch (error) {
      if (error instanceof StateFilesError && error.status === 404) {
        return undefined;
      }
      if (error instanceof StateFilesError) {
        throw new TransactionError(`Failed to read the app state: ${error.message}`);
      }
      throw error;
    }
  }

  /**
   * The body of {@link RemoteStateProvider.refreshState}, run under the upload lock.
   */
  private async refreshDirectory(): Promise<Awaited<ReturnType<RemoteStateProvider['refreshState']>>> {
    const lockFile = await this.readLockFile();

    // Keep the directory of a run whose lock is still held.
    if (lockFile.run) {
      const locks = await this.readAppLocks();
      if (locks.some((lock) => lock.lockId === lockFile.run!.lockId)) {
        return { replaced: false };
      }
    }

    // Skip the download when the directory already holds the newest sealed state.
    const newestState = await this.readNewestState();
    if (newestState?.phase === 'commit' && newestState.commitId === lockFile.refreshedCommitId) {
      await this.writeLockFile({ refreshedCommitId: lockFile.refreshedCommitId });
      return { commitId: lockFile.refreshedCommitId, replaced: false };
    }

    const stateWithFiles = await this.readStateFiles(() =>
      this.client.downloadLatestStateFiles(this.organizationId, this.appId, this.requestOptions()),
    );
    if (!stateWithFiles) {
      await this.deleteLockFile();
      return { replaced: false };
    }

    const { state } = await this.replaceStateFiles(stateWithFiles, { takeJournal: false });
    await this.writeLockFile({ refreshedCommitId: state.commitId });
    return { commitId: state.commitId, previousCommitId: lockFile.refreshedCommitId, replaced: true };
  }

  /**
   * Releases a lock, sealing the record its commit names. False when the lock is not held.
   */
  private async releaseAppLock(lockId: string): Promise<boolean> {
    const response = await this.call(() =>
      this.client.unlockAppLock(this.organizationId, this.appId, lockId, this.requestOptions()),
    );
    if (this.isSuccess(response)) {
      return true;
    }
    if (response.status === 404) {
      return false;
    }

    throw new TransactionError(`Failed to unlock the app: ${this.readErrorMessage(response)}`);
  }

  /**
   * Replaces every state file in the directory with the ones a state holds, and returns the state. The
   * directory's journal files are kept; with `takeJournal`, the state's are written beside them.
   *
   * Each file is streamed into a temporary file, so a state is not bounded by memory, and the directory
   * is changed only once every file downloaded whole and matched the SHA-256 the backend holds for it.
   */
  private async replaceStateFiles(
    stateFiles: StateWithFiles,
    { takeJournal }: { takeJournal: boolean },
  ): Promise<StateWithFiles> {
    const isJournal = (stateFileName: string): boolean => stateFileName.startsWith(JOURNAL_STATE_FILE_NAME_PREFIX);

    // Download every file before the directory changes, so a failed download leaves it as it was.
    const downloads: { filePath: string; stateFileName: string }[] = [];
    try {
      for (const stateFile of stateFiles.stateFiles) {
        if (!takeJournal && isJournal(stateFile.filename)) {
          await stateFile.content.cancel();
          continue;
        }
        const temporaryFilePath = await this.localStateProvider.getTemporaryFilePath(stateFile.filename);
        downloads.push({ filePath: temporaryFilePath, stateFileName: stateFile.filename });

        try {
          await pipeline(
            Readable.fromWeb(stateFile.content as NodeReadableStream<Uint8Array>),
            createWriteStream(temporaryFilePath),
          );
        } catch (error) {
          throw new TransactionError(`Failed to read the app state: ${error?.message ?? String(error)}`);
        }
      }

      // Take the state the backend holds over whatever the directory held, file for file.
      const downloadedNames = new Set(downloads.map(({ stateFileName }) => stateFileName));
      await this.localStateProvider.saveStates([
        ...(await this.stateFileNames())
          .filter((stateFileName) => !isJournal(stateFileName) && !downloadedNames.has(stateFileName))
          .map((stateFileName) => ({ data: undefined, stateFileName })),
        ...downloads,
      ]);
    } finally {
      await Promise.all(downloads.map(({ filePath }) => rm(filePath, { force: true })));
    }

    return stateFiles;
  }

  /**
   * The session this run acts as, on every request. Every route but the health check is behind it.
   */
  private requestOptions(): { headers: { 'x-session-id': string } } {
    return { headers: { 'x-session-id': this.sessionId } };
  }

  /**
   * Resumes the run holding `lockId` in this state directory.
   */
  private async resumeAppLock(
    lockId: string,
  ): Promise<{ commitId: string; lockId: string; resumedFrom: 'directory' | 'run' | 'sealed' }> {
    return this.withUploadLock(async () => {
      const lock = (await this.readAppLocks()).find((l) => l.lockId === lockId);
      if (!lock) {
        throw new AppLockError(`App is not locked with lock ID "${lockId}"!`, { reason: 'not-held' });
      }
      const lockFile = await this.readLockFile();

      // Continue in the directory the run was taken in, which holds everything it wrote.
      if (lockFile.run?.lockId === lockId) {
        lockFile.run.stateFiles = await this.writeRunState(lockFile.run);
        await this.writeLockFile(lockFile);
        return { commitId: lock.commitId, lockId, resumedFrom: 'directory' };
      }

      // Read what the run wrote so far. A run that wrote nothing started from the newest sealed state,
      // which is read as a refresh reads it, without its journal.
      let stateWithFiles = await this.readStateFiles(() =>
        this.client.downloadStateFiles(this.organizationId, this.appId, lock.commitId, this.requestOptions()),
      );
      const isRunWritten = stateWithFiles !== undefined;
      if (!isRunWritten) {
        stateWithFiles = await this.readStateFiles(() =>
          this.client.downloadLatestStateFiles(this.organizationId, this.appId, this.requestOptions()),
        );
      }

      const run = { commitId: lock.commitId, lockId, stateFiles: {} as { [stateFileName: string]: string } };
      if (stateWithFiles) {
        const { state, stateFiles } = await this.replaceStateFiles(stateWithFiles, { takeJournal: isRunWritten });
        if (state.commitId === lock.commitId) {
          for (const stateFile of stateFiles) {
            run.stateFiles[stateFile.filename] = stateFile.sha256;
          }
        }
      }
      run.stateFiles = await this.writeRunState(run);
      await this.writeLockFile({ refreshedCommitId: lockFile.refreshedCommitId, run });

      return { commitId: lock.commitId, lockId, resumedFrom: isRunWritten ? 'run' : 'sealed' };
    });
  }

  /**
   * Every state file the directory holds, which is every file in it but the provider's two lock
   * files and a write still in progress, and none of the directories a run writes beside them, such
   * as a generated terragrunt folder.
   */
  private async stateFileNames(): Promise<string[]> {
    try {
      return (await readdir(this.localStateDirectoryPath, { withFileTypes: true }))
        .filter(
          (entry) =>
            entry.isFile() &&
            !entry.name.startsWith('.') &&
            entry.name !== LOCK_FILE_NAME &&
            entry.name !== UPLOAD_LOCK_FILE_NAME,
        )
        .map((entry) => entry.name);
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  /**
   * Runs `body` while holding `remote-state-upload.lock`, so one write to the backend is in flight at
   * a time across every octo process on this machine. The file is deleted when `body` returns, and
   * one left by a process that is gone is taken over.
   */
  private async withUploadLock<T>(body: () => Promise<T>): Promise<T> {
    await FileUtility.ensureDirectory(this.localStateDirectoryPath);
    const uploadLockFilePath = join(this.localStateDirectoryPath, UPLOAD_LOCK_FILE_NAME);

    // Take the upload lock, waiting on a live holder.
    while (true) {
      try {
        await writeFile(uploadLockFilePath, String(process.pid), { flag: 'wx' });
        break;
      } catch (error) {
        if (error.code !== 'EEXIST') {
          throw error;
        }
      }

      const holderProcessId = Number(await readFile(uploadLockFilePath, 'utf-8').catch(() => ''));
      let isHolderAlive = !holderProcessId;
      if (holderProcessId) {
        try {
          process.kill(holderProcessId, 0);
          isHolderAlive = true;
        } catch (error) {
          isHolderAlive = error.code === 'EPERM';
        }
      }

      if (isHolderAlive) {
        await new Promise((resolveTimeout) => setTimeout(resolveTimeout, UPLOAD_LOCK_RETRY_IN_MS));
      } else {
        await rm(uploadLockFilePath, { force: true });
      }
    }

    try {
      return await body();
    } finally {
      await rm(uploadLockFilePath, { force: true });
    }
  }

  /**
   * Writes the lock file.
   */
  private async writeLockFile(lockFile: RemoteStateLockFile): Promise<void> {
    await this.localStateProvider.saveStates([
      { data: Buffer.from(JSON.stringify(lockFile, null, 2)), stateFileName: LOCK_FILE_NAME },
    ]);
  }

  /**
   * Writes the directory into the run's record as it stands, and returns the SHA-256 of every file the
   * record holds afterwards.
   *
   * The SDK's `uploadState` lands every file or none, so the record never holds part of a write. A
   * directory holding nothing writes nothing, since the backend holds no empty state.
   *
   * The files are hard linked into a snapshot directory first and streamed from there, so a state is
   * not bounded by memory, and a file another process replaces meanwhile is uploaded as it was
   * hashed: a write replaces a file by renaming over it, which leaves the linked one as it was.
   */
  private async writeRunState(run: NonNullable<RemoteStateLockFile['run']>): Promise<{ [name: string]: string }> {
    const stateFileNames = await this.stateFileNames();
    if (stateFileNames.length === 0) {
      return run.stateFiles;
    }

    const snapshotDirectoryPath = join(this.localStateDirectoryPath, `.remote-state-snapshot.${process.pid}`);
    await rm(snapshotDirectoryPath, { force: true, recursive: true });
    await FileUtility.ensureDirectory(snapshotDirectoryPath);
    try {
      // Describe every file, and stop where nothing changed since the record was last written.
      const stateFiles: { filename: string; filePath: string; sha256: string }[] = [];
      for (const stateFileName of stateFileNames) {
        const filePath = join(snapshotDirectoryPath, stateFileName);
        try {
          await link(join(this.localStateDirectoryPath, stateFileName), filePath);
        } catch (error) {
          // Skip a file deleted since the directory was listed.
          if (error.code === 'ENOENT') {
            continue;
          }
          throw error;
        }
        stateFiles.push({
          filename: stateFileName,
          filePath,
          sha256: await FileUtility.getSha256Digest(filePath),
        });
      }
      if (
        stateFiles.length === Object.keys(run.stateFiles).length &&
        stateFiles.every((stateFile) => run.stateFiles[stateFile.filename] === stateFile.sha256)
      ) {
        return run.stateFiles;
      }

      // Write every file into the record, which lands whole or not at all.
      try {
        await this.call(async () =>
          this.client.uploadState(
            this.organizationId,
            this.appId,
            run.lockId,
            await Promise.all(
              stateFiles.map(async ({ filename, filePath }) => ({ content: await openAsBlob(filePath), filename })),
            ),
            this.requestOptions(),
          ),
        );
      } catch (error) {
        if (error instanceof StateFilesError && error.status === 404) {
          throw new TransactionError(`App is not locked with lock ID "${run.lockId}"!`);
        }
        if (error instanceof StateFilesError) {
          throw new TransactionError(`Failed to write the app state: ${error.message}`);
        }
        throw error;
      }

      return Object.fromEntries(stateFiles.map((stateFile) => [stateFile.filename, stateFile.sha256]));
    } finally {
      await rm(snapshotDirectoryPath, { force: true, recursive: true });
    }
  }
}
