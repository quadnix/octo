import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jest } from '@jest/globals';
import { StateFilesError } from '@quadnix/octo-backend-state-management-service-sdk';
import { BackendUtility } from '../backend/backend.utility.js';
import { CredentialUtility } from '../credential/credential.utility.js';
import { RemoteArchiveReadError, RemoteArchiveSignInError } from './remote-archive.error.js';
import { RemoteArchiveUtility } from './remote-archive.utility.js';

const COMMIT_ID = '1767225600000-0a1b2c3d';

const STATE_PROVIDER = {
  appId: 'shop',
  environment: 'local',
  organizationId: 'an-organization',
  statePath: '.octo',
  type: 'RemoteStateProvider',
} as const;

/**
 * A file's stream, as the SDK answers it, erroring after its bytes when `error` is given.
 */
function streamOf(text: string, error?: Error): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller): void {
      controller.enqueue(new TextEncoder().encode(text));
      if (error) {
        controller.error(error);
      } else {
        controller.close();
      }
    },
  });
}

describe('RemoteArchiveUtility UT', () => {
  let cacheHome: string;
  const client = { downloadStateFiles: jest.fn<any>(), getStates: jest.fn<any>() };

  beforeEach(async () => {
    cacheHome = await mkdtemp(join(tmpdir(), 'octo-mcp-remote-archive-'));
    process.env.XDG_CACHE_HOME = cacheHome;
    jest.spyOn(BackendUtility, 'createStateManagementServiceClient').mockReturnValue(client as any);
    jest
      .spyOn(CredentialUtility, 'read')
      .mockResolvedValue({ botName: 'a-bot', expiresAt: Number.MAX_SAFE_INTEGER, session: 'a-session' });
  });

  afterEach(async () => {
    delete process.env.XDG_CACHE_HOME;
    jest.restoreAllMocks();
    client.downloadStateFiles.mockReset();
    client.getStates.mockReset();
    await rm(cacheHome, { force: true, recursive: true });
  });

  describe('download()', () => {
    it('should refuse when the server is not signed in to the environment', async () => {
      jest.spyOn(CredentialUtility, 'read').mockResolvedValue(undefined);

      await expect(RemoteArchiveUtility.download(STATE_PROVIDER, COMMIT_ID)).rejects.toThrow(RemoteArchiveSignInError);
      await expect(RemoteArchiveUtility.download(STATE_PROVIDER, COMMIT_ID)).rejects.toThrow(
        'Not signed in to Octo (local)! Call `sign_in` first.',
      );
      expect(client.downloadStateFiles).not.toHaveBeenCalled();
    });

    it('should leave nothing in the cache when a file does not download whole', async () => {
      client.downloadStateFiles.mockResolvedValue({
        state: { commitId: COMMIT_ID, phase: 'commit' },
        stateFiles: [
          { content: streamOf('{}'), filename: 'models.json' },
          { content: streamOf('{', new StateFilesError('Digest mismatch!', undefined)), filename: 'resources.json' },
        ],
      });

      await expect(RemoteArchiveUtility.download(STATE_PROVIDER, COMMIT_ID)).rejects.toThrow(RemoteArchiveReadError);
      expect(await readdir(join(cacheHome, 'octo', 'local', 'an-organization', 'shop'))).toEqual([]);
    });

    it('should refuse a state that is not sealed, and cache nothing', async () => {
      client.downloadStateFiles.mockResolvedValue({
        state: { commitId: COMMIT_ID, phase: 'open' },
        stateFiles: [{ content: streamOf('{}'), filename: 'models.json' }],
      });

      await expect(RemoteArchiveUtility.download(STATE_PROVIDER, COMMIT_ID)).rejects.toThrow(
        `State "${COMMIT_ID}" is not sealed yet!`,
      );
      expect(existsSync(RemoteArchiveUtility.getCacheDirectory(STATE_PROVIDER, COMMIT_ID))).toBe(false);
    });

    it('should answer nothing for a commit the backend does not hold', async () => {
      client.downloadStateFiles.mockRejectedValue(new StateFilesError('Not found!', 404));

      expect(await RemoteArchiveUtility.download(STATE_PROVIDER, COMMIT_ID)).toBeUndefined();
    });

    it('should download every file of a sealed state into the cache once', async () => {
      client.downloadStateFiles.mockImplementation(async () => ({
        state: { commitId: COMMIT_ID, phase: 'commit' },
        stateFiles: [
          { content: streamOf('{"data":{}}'), filename: 'models.json' },
          { content: streamOf('{}'), filename: 'journal.1767225610000-1b2c3d4e.apply.json' },
        ],
      }));

      const directory = await RemoteArchiveUtility.download(STATE_PROVIDER, COMMIT_ID);
      const again = await RemoteArchiveUtility.download(STATE_PROVIDER, COMMIT_ID);

      expect(directory).toBe(join(cacheHome, 'octo', 'local', 'an-organization', 'shop', COMMIT_ID));
      expect(again).toBe(directory);
      expect((await readdir(directory!)).sort()).toEqual(['journal.1767225610000-1b2c3d4e.apply.json', 'models.json']);
      expect(await readFile(join(directory!, 'models.json'), 'utf8')).toBe('{"data":{}}');
      expect(client.downloadStateFiles).toHaveBeenCalledTimes(1);
      expect(client.downloadStateFiles).toHaveBeenCalledWith('an-organization', 'shop', COMMIT_ID, {
        headers: { 'x-session-id': 'a-session' },
      });
    });
  });

  describe('listSealed()', () => {
    it('should refuse when the backend refuses a page', async () => {
      client.getStates.mockResolvedValue({ data: { message: 'Forbidden' }, status: 403, statusText: 'Forbidden' });

      await expect(RemoteArchiveUtility.listSealed(STATE_PROVIDER)).rejects.toThrow(
        "Cannot read the app's states: Forbidden",
      );
    });

    it('should list the first page of sealed states in the backend order with one call', async () => {
      client.getStates.mockResolvedValue({
        data: { lastEvaluatedCommitId: 'b', states: [{ commitId: 'a' }, { commitId: 'b' }] },
        status: 200,
      });

      const { hasOlder, states } = await RemoteArchiveUtility.listSealed(STATE_PROVIDER);

      expect(states.map(({ commitId }) => commitId)).toEqual(['a', 'b']);
      expect(hasOlder).toBe(true);
      expect(client.getStates).toHaveBeenCalledTimes(1);
      expect(client.getStates.mock.calls[0].slice(2, 5)).toEqual([undefined, undefined, 'commit']);
    });

    it('should say none are older when the backend names no further page', async () => {
      client.getStates.mockResolvedValue({ data: { states: [{ commitId: 'a' }] }, status: 200 });

      expect((await RemoteArchiveUtility.listSealed(STATE_PROVIDER)).hasOlder).toBe(false);
    });
  });
});
