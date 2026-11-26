import { createHash, randomBytes } from 'node:crypto';
import type {
  ModelSerializedOutput,
  ResourceSerializedOutput,
  TerraformFolderOutput,
  TerraformResourceOutput,
} from '../../app.type.js';
import { Factory } from '../../decorators/factory.decorator.js';
import { AppLockError, StateNotFoundTransactionError, TransactionError } from '../../errors/index.js';
import {
  AppLockRefusedEvent,
  AppLockTakenEvent,
  AppUnlockedEvent,
  AppUnlockingEvent,
  StateFilesSavedEvent,
  StateFilesSavingEvent,
  StateRefreshedEvent,
} from '../../events/index.js';
import { EventService } from '../event/event.service.js';
import {
  type IStateProvider,
  JOURNAL_COMMANDS_BEFORE_LOCK,
  JOURNAL_STATE_FILE_NAME_PREFIX,
  MODEL_STATE_FILE_NAME,
} from './state-provider.interface.js';

/**
 * The `userData` written beside the model graph in `models.json`.
 *
 * @group Services/State Management
 */
export type ModelStateUserData = {
  packageVersions?: { [packageName: string]: string };
  terraformFolders?: TerraformFolderOutput[];
  version?: number;
};

/**
 * The `userData` written beside the resource graph in `resources-actual.json` and
 * `resources-old.json`.
 *
 * @group Services/State Management
 */
export type ResourceStateUserData = {
  terraformFolders?: TerraformFolderOutput[];
  terraformResources?: TerraformResourceOutput[];
  version?: number;
};

/**
 * `models.json`: the model graph as it stands after the last commit.
 *
 * @group Services/State Management
 */
export type ModelStateFile = {
  /**
   * The model graph.
   */
  data: ModelSerializedOutput;
  /**
   * What octo records beside the graph: the state's version, the package versions that wrote it, and
   * the terraform folders it generated.
   */
  userData: ModelStateUserData;
};

/**
 * `resources-actual.json`, the resource graph as it stands after the last commit, and
 * `resources-old.json`, the resource graph as intent described it on the last commit.
 *
 * @group Services/State Management
 */
export type ResourceStateFile = {
  /**
   * The resource graph.
   */
  data: ResourceSerializedOutput;
  /**
   * What octo records beside the graph: the state's version, and the terraform folders and blocks it
   * generated.
   */
  userData: ResourceStateUserData;
};

/**
 * `imports.json`: the sealed state of each app this one extends (`extends:<index>`) and each store it
 * reads (`stores:<name>`), as the last `generate` read them, so every later command of the run reads
 * the same.
 *
 * @group Services/State Management
 */
export type ImportStateFile = {
  [importKey: string]: { modelState: ModelStateFile; resourceState: ResourceStateFile };
};

/**
 * `resource-state-<resourceId>.json`, with each `/` of the id written as `.`: what an external
 * resource's action made of it — the inputs it was given, the properties it was asked for, and the
 * response it produced. It exists only between the action succeeding and the `commit` that folds it
 * into the resource graph, and while it exists it is the truth about that resource.
 *
 * @group Services/State Management
 */
export type ExternalResourceStateFile = {
  /**
   * The inputs the action was given.
   */
  inputs: { [key: string]: unknown };
  /**
   * The properties the resource was asked to have.
   */
  properties: { [key: string]: unknown };
  /**
   * What the action returned, which becomes the resource's response.
   */
  response: { [key: string]: string };
};

/**
 * Serializes one state file.
 *
 * Formatted rather than written as a single line, because these files are committed: a reviewer
 * reading the pull request that produced them sees which entries moved, and a merge conflict lands
 * on the entries that actually collide instead of on the whole file.
 */
function serializeState(stateFile: ModelStateFile | ResourceStateFile): Buffer {
  return Buffer.from(JSON.stringify(stateFile, null, 2));
}

/**
 * Reads and writes Octo's state files through the configured {@link IStateProvider}.
 *
 * Resolve it from the {@link Container} when you need to inspect what the last run recorded.
 * Octo manages its own state files, so writing through this service is rarely the right move.
 *
 * @group Services/State Management
 */
export class StateManagementService {
  /**
   * The resource graph as it stands after the last commit.
   */
  readonly actualResourceStateFileName: string = 'resources-actual.json';

  /**
   * The prefix of each record an external resource's action writes, until `commit` folds it into
   * the resource graph.
   */
  readonly externalResourceStateFileNamePrefix: string = 'resource-state-';

  /**
   * The other apps' sealed states the last `generate` read.
   */
  readonly importStateFileName: string = 'imports.json';

  /**
   * The model graph as it stands after the last commit.
   */
  readonly modelStateFileName: string = MODEL_STATE_FILE_NAME;

  /**
   * The resource graph as intent described it on the last commit.
   */
  readonly oldResourceStateFileName: string = 'resources-old.json';

  /**
   * The version of the state files this octo writes, and the only one it reads.
   */
  readonly stateVersion: number = 1;

  private readonly stateProvider: IStateProvider;

  /**
   * @param stateProvider Where state is read from and written to.
   */
  constructor(stateProvider: IStateProvider) {
    this.stateProvider = stateProvider;
  }

  /**
   * Refuses a state file another version of octo wrote. A file written before versions were recorded
   * holds none, and is read.
   *
   * @internal
   */
  assertStateVersion(subject: string, version: number | undefined): void {
    if (version !== undefined && version !== this.stateVersion) {
      throw new TransactionError(`${subject} is state version ${version}, this octo reads ${this.stateVersion}!`);
    }
  }

  /**
   * Clears what an external resource's action recorded.
   *
   * @internal
   */
  async deleteExternalResourceState(resourceId: string): Promise<void> {
    await this.saveStates([{ data: undefined, stateFileName: this.externalResourceStateFileName(resourceId) }]);
  }

  /**
   * The id of the lock currently held, or `undefined` when the app is unlocked.
   */
  async getAppLock(): Promise<string | undefined> {
    return this.stateProvider.getAppLock();
  }

  /**
   * What an external resource's action made of it, if `commit` has not folded that into the resource
   * graph yet. Undefined once it has, or before the action has ever run.
   *
   * @internal
   */
  async getExternalResourceState(resourceId: string): Promise<ExternalResourceStateFile | undefined> {
    const recordedState = await this.getState(this.externalResourceStateFileName(resourceId), Buffer.from(''));
    return recordedState.length > 0 ? JSON.parse(recordedState.toString()) : undefined;
  }

  /**
   * The other apps' sealed states the last `generate` read, or `undefined` before any has.
   *
   * @internal
   */
  async getImportState(): Promise<ImportStateFile | undefined> {
    const importState = await this.getState(this.importStateFileName, Buffer.from(''));
    return importState.length > 0 ? JSON.parse(importState.toString()) : undefined;
  }

  /**
   * Reads the model graph. Returns an empty graph when no state exists yet.
   */
  async getModelState(stateFileName: string, { freeze = true }: { freeze?: boolean } = {}): Promise<ModelStateFile> {
    try {
      const modelState: ModelStateFile = JSON.parse((await this.getState(stateFileName)).toString(), (_k, v) =>
        v && freeze ? Object.freeze(v) : v,
      );
      this.assertStateVersion(`State "${stateFileName}"`, modelState.userData.version);
      return modelState;
    } catch (error) {
      if (error instanceof StateNotFoundTransactionError) {
        return this.emptyModelState();
      } else {
        throw error;
      }
    }
  }

  /**
   * The response of one resource: what an external resource's action published and `commit` has not
   * recorded yet, falling back to what the last commit recorded. Undefined when neither holds it.
   *
   * @internal
   */
  async getResourceResponse(resourceId: string): Promise<Record<string, string> | undefined> {
    const recordedState = await this.getExternalResourceState(resourceId);
    if (recordedState) {
      return recordedState.response;
    }

    const { data } = await this.getResourceState(this.actualResourceStateFileName);
    const serializedResource = Object.values(data.resources).find((r) => r.resource.resourceId === resourceId);
    if (!serializedResource) {
      return undefined;
    }

    return Object.entries(serializedResource.resource.response).reduce(
      (accumulator, [key, value]) => {
        accumulator[key] = String(value);
        return accumulator;
      },
      {} as Record<string, string>,
    );
  }

  /**
   * Reads a resource graph. Returns an empty graph when no state exists yet.
   */
  async getResourceState(
    stateFileName: string,
    { freeze = true }: { freeze?: boolean } = {},
  ): Promise<ResourceStateFile> {
    try {
      const resourceState: ResourceStateFile = JSON.parse((await this.getState(stateFileName)).toString(), (_k, v) =>
        v && freeze ? Object.freeze(v) : v,
      );
      this.assertStateVersion(`State "${stateFileName}"`, resourceState.userData.version);
      return resourceState;
    } catch (error) {
      if (error instanceof StateNotFoundTransactionError) {
        return this.emptyResourceState();
      } else {
        throw error;
      }
    }
  }

  /**
   * The other apps' sealed states this app's newest sealed state was built on, or `undefined` when it
   * read none.
   *
   * @internal
   */
  async getSealedImportState(): Promise<ImportStateFile | undefined> {
    const [importState] = await this.stateProvider.getSealedStates([this.importStateFileName]);
    return importState && importState.length > 0 ? JSON.parse(importState.toString()) : undefined;
  }

  /**
   * The model graph and the resource graph of the newest sealed state, both from the one seal. A graph
   * the sealed state does not hold, or all of them when nothing is sealed yet, is empty.
   */
  async getSealedState(): Promise<{ modelState: ModelStateFile; resourceState: ResourceStateFile }> {
    const [modelState, resourceState] = await this.stateProvider.getSealedStates([
      this.modelStateFileName,
      this.actualResourceStateFileName,
    ]);

    return {
      modelState: modelState ? JSON.parse(modelState.toString()) : this.emptyModelState(),
      resourceState: resourceState ? JSON.parse(resourceState.toString()) : this.emptyResourceState(),
    };
  }

  /**
   * Reads a state file as-is.
   *
   * @param stateFileName The file's name in the state provider.
   * @param defaultValue Returned instead of throwing when the file does not exist.
   */
  async getState(stateFileName: string, defaultValue?: any): Promise<Buffer> {
    try {
      return await this.stateProvider.getState(stateFileName);
    } catch (error) {
      if (error instanceof StateNotFoundTransactionError && defaultValue) {
        return defaultValue;
      } else {
        throw error;
      }
    }
  }

  /**
   * A new path where a writer prepares a file. See {@link IStateProvider.getTemporaryFilePath}.
   */
  async getTemporaryFilePath(name: string): Promise<string> {
    return this.stateProvider.getTemporaryFilePath(name);
  }

  /**
   * Whether `lockId` is the lock currently held.
   *
   * @throws {@link TransactionError} With the message `Invalid lock ID!` when a different lock is held.
   */
  async isAppLocked(lockId: string): Promise<boolean> {
    return this.stateProvider.isAppLocked(lockId);
  }

  /**
   * The resource id of every external resource record a `commit` has not folded into the resource
   * graph yet.
   *
   * A record is written the moment an action succeeds and cleared by the commit that records it, so
   * one still here belongs to a run that did not finish.
   *
   * @internal
   */
  async listExternalResourceStateIds(): Promise<string[]> {
    const stateFileNames = await this.stateProvider.listStates(this.externalResourceStateFileNamePrefix);

    return stateFileNames
      .filter((stateFileName) => stateFileName.endsWith('.json'))
      .map((stateFileName) =>
        stateFileName.slice(this.externalResourceStateFileNamePrefix.length, -'.json'.length).replace(/\./g, '/'),
      );
  }

  /**
   * The names of the state files whose name starts with `prefix`. See {@link IStateProvider.listStates}.
   */
  async listStates(prefix: string): Promise<string[]> {
    return this.stateProvider.listStates(prefix);
  }

  /**
   * Takes the app lock and returns its id. With `lockId`, resumes the run already holding it.
   *
   * A new lock is refused while the state holds a journal file of any command but `generate`,
   * `validate` or `lock`: a run that finished without its journal being archived.
   *
   * @throws {@link AppLockError}
   * * When a lock is held, naming the id that holds it.
   * * When `lockId` is given and is not the lock held.
   * * When the state holds journal files of an unfinished run.
   */
  async lockApp(lockId?: string): ReturnType<IStateProvider['lockApp']> {
    const eventService = EventService.getInstance();

    let lock: Awaited<ReturnType<IStateProvider['lockApp']>>;
    try {
      // Refuse a new lock over journal files no lock owns.
      if (!lockId && !(await this.stateProvider.getAppLock())) {
        const unfinishedStateFileNames = (await this.stateProvider.listStates(JOURNAL_STATE_FILE_NAME_PREFIX)).filter(
          (stateFileName) => !JOURNAL_COMMANDS_BEFORE_LOCK.includes(stateFileName.split('.')[2]),
        );
        if (unfinishedStateFileNames.length > 0) {
          throw new AppLockError(
            `State holds the journal of a run that was never archived: ${unfinishedStateFileNames.join(', ')}! ` +
              'Move or delete these files, then lock again.',
            { reason: 'unfinished', stateFileNames: unfinishedStateFileNames },
          );
        }
      }

      lock = await this.stateProvider.lockApp(
        lockId ? { lockId } : { commitId: `${Date.now()}-${randomBytes(4).toString('hex')}` },
      );
    } catch (error) {
      if (error instanceof AppLockError) {
        await eventService.emitAndWait(
          new AppLockRefusedEvent(undefined, {
            holder: error.holder,
            newestCommitId: error.newestCommitId,
            reason: error.reason,
            refreshedCommitId: error.refreshedCommitId,
            stateFileNames: error.stateFileNames,
          }),
        );
      }
      throw error;
    }

    await eventService.emitAndWait(
      new AppLockTakenEvent(undefined, {
        commitId: lock.commitId,
        lockId: lock.lockId,
        resumed: !!lockId,
        resumedFrom: lock.resumedFrom,
      }),
    );
    return lock;
  }

  /**
   * Brings the state up to the newest a run may plan against. See {@link IStateProvider.refreshState}.
   */
  async refreshState(): Promise<Awaited<ReturnType<IStateProvider['refreshState']>>> {
    const refreshed = await this.stateProvider.refreshState();
    await EventService.getInstance().emitAndWait(new StateRefreshedEvent(undefined, refreshed));
    return refreshed;
  }

  /**
   * Records what an external resource's action made of it. The next run reads it back rather than
   * asking the resource graph, which does not learn any of this until `commit`.
   *
   * @internal
   */
  async saveExternalResourceState(resourceId: string, state: ExternalResourceStateFile): Promise<void> {
    await this.saveStates([
      { data: Buffer.from(JSON.stringify(state)), stateFileName: this.externalResourceStateFileName(resourceId) },
    ]);
  }

  /**
   * Records the other apps' sealed states this `generate` read.
   *
   * @internal
   */
  async saveImportState(importState: ImportStateFile): Promise<void> {
    await this.saveStates([
      { data: Buffer.from(JSON.stringify(importState)), stateFileName: this.importStateFileName },
    ]);
  }

  /**
   * @internal
   */
  async saveModelState(
    stateFileName: string,
    data: ModelSerializedOutput,
    userData: ModelStateUserData,
  ): Promise<void> {
    await this.saveStates([{ data: serializeState({ data, userData }), stateFileName }]);
  }

  /**
   * @internal
   */
  async saveResourceState(
    stateFileName: string,
    data: ResourceSerializedOutput,
    userData: ResourceStateUserData,
  ): Promise<void> {
    await this.saveStates([{ data: serializeState({ data, userData }), stateFileName }]);
  }

  /**
   * Writes state files as-is and as one change, moving each one given a `filePath` and deleting each
   * one given no `data`. Listeners of {@link StateFilesSavingEvent} may add files to the change first.
   */
  async saveStates(stateFiles: Parameters<IStateProvider['saveStates']>[0]): Promise<void> {
    const eventService = EventService.getInstance();

    await eventService.emitAndWait(new StateFilesSavingEvent(undefined, { stateFiles }));
    await this.stateProvider.saveStates(stateFiles);

    eventService.emit(
      new StateFilesSavedEvent(undefined, {
        stateFiles: stateFiles.map((stateFile) => {
          const data = 'data' in stateFile ? stateFile.data : undefined;
          return {
            data,
            md5: data === undefined ? undefined : createHash('md5').update(data).digest('hex'),
            stateFileName: stateFile.stateFileName,
          };
        }),
      }),
    );
  }

  /**
   * Seals the run and releases the app lock. Unlocking an app that is not locked is not an error.
   *
   * In order: listeners of {@link AppUnlockingEvent} write the last of the run, and a failure there
   * keeps the lock held; the provider seals the run and releases the lock, see {@link IStateProvider.unlockApp}.
   *
   * @throws {@link TransactionError} With the message `Invalid lock ID!` when a different lock is held.
   */
  async unlockApp(lockId: string): Promise<void> {
    const eventService = EventService.getInstance();

    await eventService.emitAndWait(new AppUnlockingEvent(undefined, { lockId }));

    // Stop when no lock is held, and refuse to touch the journal of another.
    const heldLockId = await this.stateProvider.getAppLock();
    if (!heldLockId) {
      return;
    }
    if (heldLockId !== lockId) {
      throw new TransactionError('Invalid lock ID!');
    }

    await this.stateProvider.unlockApp(lockId);

    await eventService.emitAndWait(new AppUnlockedEvent(undefined, { lockId }));
  }

  /**
   * @internal
   */
  private emptyModelState(): ModelStateFile {
    return { data: { anchors: [], dependencies: [], models: {}, modules: {}, overlays: [] }, userData: {} };
  }

  /**
   * @internal
   */
  private emptyResourceState(): ResourceStateFile {
    return { data: { dependencies: [], resources: {} }, userData: {} };
  }

  /**
   * @internal
   */
  private externalResourceStateFileName(resourceId: string): string {
    // A resource id is not a file name - it carries `/` where a resource is named after a path, and
    // a state file name is one thing in a directory, in an object store, and in a URL path segment.
    // A resource id holds no `.`, so the separator stands in for the slash and reads back as one.
    return `${this.externalResourceStateFileNamePrefix}${resourceId.replace(/\//g, '.')}.json`;
  }
}

/**
 * @internal
 */
@Factory<StateManagementService>(StateManagementService)
export class StateManagementServiceFactory {
  private static instance: StateManagementService;

  /**
   * @internal
   */
  static async create(stateProvider?: IStateProvider): Promise<StateManagementService> {
    if (!this.instance) {
      if (!stateProvider) {
        throw new TransactionError(
          `Failed to create instance of "${StateManagementService.name}" due to insufficient arguments!`,
        );
      } else {
        this.instance = new StateManagementService(stateProvider);
        return this.instance;
      }
    } else {
      if (!stateProvider) {
        return this.instance;
      } else {
        this.instance = new StateManagementService(stateProvider);
        return this.instance;
      }
    }
  }
}
