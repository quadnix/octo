import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jest } from '@jest/globals';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { RemoteArchiveSignInError } from '../../utilities/remote-archive/remote-archive.error.js';
import { TestDefinitionUtility } from '../../utilities/test-helpers/test-definition.utility.js';
import { ModuleKnowledgeService } from '../module-knowledge/module-knowledge.service.js';
import { ProjectKnowledgeUtility } from './project-knowledge.utility.js';

const COMMIT_ID = '1767225600000-0a1b2c3d';
const PREVIOUS_COMMIT_ID = '1767139200000-0a1b2c3d';
const OLDER_COMMIT_ID = '1767052800000-0a1b2c3d';
const COMMAND_ID = '1767225610000-1b2c3d4e';

const HEADER = { command: 'apply', commandId: COMMAND_ID, host: 'laptop', startedAt: 1767225610000, version: 1 };

const STARTED = {
  args: ['apply'],
  binary: 'terragrunt',
  dir: '.octo-tf',
  process: 1,
  sequence: 3,
  time: 3,
  type: 'started',
};
const EXITED = { exitCode: 1, process: 1, sequence: 5, time: 5, type: 'exited' };
const TERRAFORM_TEXT =
  'STDOUT [region-module] terraform: aws_vpc.vpc-shop: Refreshing state...\n' +
  'STDOUT [receipts-module] terraform: aws_s3_bucket.bucket-shop-receipts: Creating...\n' +
  'ERROR  [receipts-module] terraform: │ Error: creating S3 Bucket (shop-receipts): BucketAlreadyExists\n' +
  'ERROR  [receipts-module] terraform: │ \n' +
  'ERROR  [receipts-module] terraform: ╵\n';

describe('ProjectKnowledgeUtility UT', () => {
  const modules = new ModuleKnowledgeService();
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-project-knowledge-'));
    const archiveDirectory = join(projectDirectory, '.octo', 'archives', COMMIT_ID);
    await mkdir(archiveDirectory, { recursive: true });
    await TestDefinitionUtility.write(projectDirectory, { statePath: '.octo', type: 'LocalStateProvider' });

    // An apply that failed on the bucket of one module, while another module succeeded.
    await writeFile(
      join(archiveDirectory, `journal.${COMMAND_ID}.apply.json`),
      JSON.stringify({
        ...HEADER,
        entries: [
          { name: '', payload: { moduleId: 'receipts-module' }, sequence: 1, time: 1, type: 'ModuleEvent' },
          {
            name: '',
            payload: { error: { message: 'Terraform exited with 1!', name: 'Error' }, nextStep: 'Fix it, then apply.' },
            sequence: 2,
            time: 2,
            type: 'CommandFailedEvent',
          },
        ],
      }),
    );
    await writeFile(
      join(archiveDirectory, `journal.${COMMAND_ID}.apply.terraform.json`),
      JSON.stringify({
        ...HEADER,
        outputs: [
          STARTED,
          {
            process: 1,
            sequence: 4,
            stream: 'stdout',
            text: TERRAFORM_TEXT,
            time: 4,
            type: 'output',
          },
          EXITED,
        ],
      }),
    );

    // The commit that sealed the run.
    const commitCommandId = '1767225620000-2c3d4e5f';
    await writeFile(
      join(archiveDirectory, `journal.${commitCommandId}.commit.json`),
      JSON.stringify({
        ...HEADER,
        command: 'commit',
        commandId: commitCommandId,
        entries: [
          {
            name: '',
            payload: { emptiedModuleIds: [], resources: [], responses: [], warnings: [] },
            sequence: 1,
            time: 1,
            type: 'CommitModeCompletedEvent',
          },
          { name: '', payload: {}, sequence: 2, time: 2, type: 'AppUnlockingEvent' },
        ],
        startedAt: 1767225620000,
      }),
    );

    // The graph the commit before it left.
    await writeFile(
      join(archiveDirectory, 'models.json'),
      JSON.stringify({
        data: {
          anchors: [],
          dependencies: [],
          models: {
            'region=eu-west-1,account=123456789012,app=shop': {
              className: '@octo/AwsSingleAzRegion',
              model: { regionId: 'eu-west-1' },
              moduleId: 'region-module',
              nodeName: 'region',
            },
          },
          modules: {
            'region-module': { className: '@octo/AwsSingleAzRegionModule', inputs: {} },
          },
          overlays: [],
        },
        userData: {},
      }),
    );
  });

  afterEach(async () => {
    await rm(projectDirectory, { force: true, recursive: true });
  });

  describe('readIndex()', () => {
    it('should answer nothing for a directory without a definition file', async () => {
      expect(await ProjectKnowledgeUtility.readIndex(join(projectDirectory, '.octo'), modules)).toBeUndefined();
    });

    it("should map the current state's modules with their nodes, the run in progress, and the archives", async () => {
      const { map } = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      expect(map).toContain(
        `## Modules, as of archive ${COMMIT_ID}\n` +
          '- region-module (@octo/AwsSingleAzRegionModule)\n' +
          `  - graph:${COMMIT_ID}#region=eu-west-1,account=123456789012,app=shop — region`,
      );
      expect(map).toContain('## Run in progress\nNo command has run since the last archive.');
      expect(map).toContain(
        `## Current state: archive ${COMMIT_ID} (2026-01-01T00:00:00.000Z)\n` +
          `- graph:${COMMIT_ID} — Model graph of archive ${COMMIT_ID}\n` +
          `- run:${COMMAND_ID} — apply ${COMMAND_ID}: Last recorded: CommandFailedEvent.\n` +
          '- run:1767225620000-2c3d4e5f — commit 1767225620000-2c3d4e5f: Last recorded: AppUnlockingEvent.',
      );
      expect(map).toContain('## Previous state\nNo previous archive is on disk.');
      expect(map).not.toContain('State is remote');
    });

    describe("with a module not octo's own", () => {
      beforeEach(async () => {
        await writeFile(
          join(projectDirectory, '.octo', 'archives', COMMIT_ID, 'models.json'),
          JSON.stringify({
            data: {
              anchors: [],
              dependencies: [],
              models: {},
              modules: {
                'queue-module': { className: '@shop/ShopQueueModule', inputs: {} },
                'region-module': { className: '@octo/AwsSingleAzRegionModule', inputs: {} },
              },
              overlays: [],
            },
            userData: {},
          }),
        );
      });

      it('should say `index_modules` reads its docs while the code is not read', async () => {
        const { map } = (await ProjectKnowledgeUtility.readIndex(projectDirectory, new ModuleKnowledgeService()))!;

        expect(map).toContain(
          "- queue-module (@shop/ShopQueueModule) — the project's own code or a library; `index_modules` reads its " +
            'docs, and changes nothing\n- region-module (@octo/AwsSingleAzRegionModule)\n',
        );
      });

      it('should name the address of its docs once the code is read', async () => {
        const readModules = new ModuleKnowledgeService();
        jest.spyOn(readModules, 'describe').mockResolvedValue({
          chunks: [
            {
              address: 'project:src/modules/queue/shop-queue.module.ts#ShopQueueModule',
              collection: 'Project Modules',
              content: 'ShopQueueModule.',
              names: ['ShopQueueModule'],
              summary: 'A queue for order events.',
              title: 'ShopQueueModule',
            },
          ],
          map: [],
        });

        const { map } = (await ProjectKnowledgeUtility.readIndex(projectDirectory, readModules))!;

        expect(map).toContain(
          '- queue-module (@shop/ShopQueueModule) — its docs: ' +
            'project:src/modules/queue/shop-queue.module.ts#ShopQueueModule\n' +
            '- region-module (@octo/AwsSingleAzRegionModule)\n',
        );
      });
    });

    it("should index the project's rules, and map them after its state", async () => {
      await writeFile(
        join(projectDirectory, 'rules.yaml'),
        'rules:\n  - name: one-region\n    reason: Data stays in the EU.\n    select: modules\n    assert: "true"\n',
      );

      const index = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      expect(index.lookup('Project Rules')!.map(({ address, summary }) => `${address} ${summary}`)).toEqual([
        'rule:one-region Data stays in the EU.',
      ]);
      expect(index.map).toMatch(
        /## Previous state\n.*\n\n## Rules\nRules are written in .*\nThe rules file holds 1 rule/,
      );
    });

    it('should say that only the archives this machine sealed are on disk, for remote state', async () => {
      await TestDefinitionUtility.write(projectDirectory, {
        appId: 'shop',
        organizationId: 'an-organization',
        sessionId: 'a-session',
        statePath: '.octo',
        type: 'RemoteStateProvider',
      });

      const { map } = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      expect(map).toContain('State is remote: only the archives this machine sealed are on disk');
    });

    describe('on remote state', () => {
      const client = { downloadStateFiles: jest.fn<any>(), getStates: jest.fn<any>() };

      beforeEach(async () => {
        await TestDefinitionUtility.write(projectDirectory, {
          appId: 'shop',
          environment: 'local',
          organizationId: 'an-organization',
          sessionId: 'a-session',
          statePath: '.octo',
          type: 'RemoteStateProvider',
        });
        jest.spyOn(BackendUtility, 'createStateManagementServiceClient').mockReturnValue(client as any);
        jest
          .spyOn(CredentialUtility, 'read')
          .mockResolvedValue({ botName: 'a-bot', expiresAt: Number.MAX_SAFE_INTEGER, session: 'a-session' });
      });

      afterEach(async () => {
        jest.restoreAllMocks();
        client.downloadStateFiles.mockReset();
        client.getStates.mockReset();
      });

      it('should refuse to list Archives when the server is not signed in', async () => {
        jest.spyOn(CredentialUtility, 'read').mockResolvedValue(undefined);

        await expect(
          ProjectKnowledgeUtility.readIndex(projectDirectory, modules, { collection: 'Archives' }),
        ).rejects.toThrow(RemoteArchiveSignInError);
      });

      it('should ask the backend for nothing unless Archives is listed or an archive not on disk is read', async () => {
        await ProjectKnowledgeUtility.readIndex(projectDirectory, modules, { collection: 'Runs' });
        await ProjectKnowledgeUtility.readIndex(projectDirectory, modules, { address: `archive:${COMMIT_ID}` });

        expect(client.getStates).not.toHaveBeenCalled();
        expect(client.downloadStateFiles).not.toHaveBeenCalled();
      });

      it('should list the sealed states of the backend in its order, saying where each is', async () => {
        client.getStates.mockResolvedValue({
          data: {
            states: [
              { commitId: COMMIT_ID, sealedAt: 1767225630000 },
              { commitId: PREVIOUS_COMMIT_ID },
              { commitId: OLDER_COMMIT_ID, sealedAt: 1767052830000 },
            ],
          },
          status: 200,
        });
        await mkdir(join(projectDirectory, '.octo', 'archives', PREVIOUS_COMMIT_ID), { recursive: true });

        const index = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules, { collection: 'Archives' }))!;

        expect(index.lookup('Archives')!.map(({ address, summary }) => `${address} ${summary}`)).toEqual([
          `archive:${COMMIT_ID} 2026-01-01T00:00:30.000Z, on disk`,
          `archive:${PREVIOUS_COMMIT_ID} on disk`,
          `archive:${OLDER_COMMIT_ID} 2025-12-30T00:00:30.000Z, on the backend`,
        ]);
        expect(client.getStates).toHaveBeenCalledTimes(1);
      });

      it('should download an archive not on disk once, and read it and the commands under it', async () => {
        const commandId = '1767052810000-1b2c3d4e';
        client.downloadStateFiles.mockImplementation(async () => ({
          state: { commitId: OLDER_COMMIT_ID, phase: 'commit' },
          stateFiles: [
            {
              content: new Blob([JSON.stringify({ ...HEADER, command: 'generate', commandId, entries: [] })]).stream(),
              filename: `journal.${commandId}.generate.json`,
            },
          ],
        }));

        const archive = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules, {
          address: `archive:${OLDER_COMMIT_ID}`,
        }))!;
        const command = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules, {
          address: `run:${commandId}`,
        }))!;

        expect(archive.read(`archive:${OLDER_COMMIT_ID}`).chunk!.content).toContain(
          `- run:${commandId} — generate ${commandId}: Recorded no event.`,
        );
        expect(command.read(`run:${commandId}`).chunk).toBeDefined();
        expect(client.downloadStateFiles).toHaveBeenCalledTimes(1);
      });
    });

    it('should say no state is on disk for a test state provider', async () => {
      await TestDefinitionUtility.write(projectDirectory, { type: 'TestStateProvider' });

      const { map } = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      expect(map).toContain('TestStateProvider keeps state in memory, so none is on disk.');
    });

    it('should say no archive is on disk when none is', async () => {
      await rm(join(projectDirectory, '.octo', 'archives'), { force: true, recursive: true });
      await writeFile(
        join(projectDirectory, '.octo', `journal.${COMMAND_ID}.apply.json`),
        JSON.stringify({ ...HEADER, entries: [] }),
      );

      const { map } = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      expect(map).not.toContain('## Modules');
      expect(map).toContain(`## Run in progress\n- run:${COMMAND_ID} — apply ${COMMAND_ID}`);
      expect(map).toContain('## Current state\nNo archive is on disk.');
    });

    it('should list every archive newest first, and read an older one only when an address names it', async () => {
      const archives = join(projectDirectory, '.octo', 'archives');
      for (const [commitId, commandId] of [
        [PREVIOUS_COMMIT_ID, '1767139210000-1b2c3d4e'],
        [OLDER_COMMIT_ID, '1767052810000-1b2c3d4e'],
      ]) {
        await mkdir(join(archives, commitId));
        await writeFile(
          join(archives, commitId, `journal.${commandId}.generate.json`),
          JSON.stringify({ ...HEADER, command: 'generate', commandId, entries: [] }),
        );
      }
      await mkdir(join(archives, '066c2e88-d592-4f32-97ad-eb30c77f88af'));

      const index = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;
      const older = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules, {
        address: 'run:1767052810000-1b2c3d4e',
      }))!;

      expect(index.lookup('Archives')!.map(({ address, summary }) => `${address} ${summary}`)).toEqual([
        `archive:${COMMIT_ID} 2026-01-01T00:00:00.000Z`,
        `archive:${PREVIOUS_COMMIT_ID} 2025-12-31T00:00:00.000Z`,
        `archive:${OLDER_COMMIT_ID} 2025-12-30T00:00:00.000Z`,
      ]);
      expect(index.map).toContain(
        `## Previous state: archive ${PREVIOUS_COMMIT_ID} (2025-12-31T00:00:00.000Z)\n` +
          `Archive ${PREVIOUS_COMMIT_ID} holds no model graph.\n` +
          '- run:1767139210000-1b2c3d4e — generate 1767139210000-1b2c3d4e: Recorded no event.',
      );
      expect(index.read('run:1767052810000-1b2c3d4e').chunk).toBeUndefined();
      expect(older.read('run:1767052810000-1b2c3d4e').chunk).toBeDefined();
      expect(older.read(`archive:${OLDER_COMMIT_ID}`).chunk!.content).toContain(
        '- run:1767052810000-1b2c3d4e — generate 1767052810000-1b2c3d4e',
      );
    });

    it('should list a command with no Terraform log under it, although octo recorded one', async () => {
      const index = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      const { children, chunk } = index.read(`run:${COMMAND_ID}`);

      expect(chunk!.content).toBe(
        [
          JSON.stringify(HEADER),
          'DEBUG: Module loaded. {"moduleId":"receipts-module","name":""}',
          'CommandFailedEvent {"error":{"message":"Terraform exited with 1!","name":"Error"},' +
            '"nextStep":"Fix it, then apply."}',
        ].join('\n'),
      );
      expect(children).toEqual([]);
    });

    it('should find what a validate plans to destroy, and the data it loses', async () => {
      const validateId = '1767225605000-2c3d4e5f';
      const report = {
        attributedChanges: [],
        confidence: 'approximate',
        dataLoss: [
          {
            address: 'aws_dynamodb_table.dynamodb-orders',
            message: 'Replacing the table deletes every item in it!',
            moduleId: 'orders-module',
            resourceId: 'dynamodb-orders',
          },
        ],
        drift: [],
        failures: [],
        intentChanges: [
          {
            moduleId: 'orders-module',
            octoAction: 'replace',
            reason: 'KeySchema is force-new on aws_dynamodb_table',
            resourceContext: '@octo/dynamodb=dynamodb-orders',
            resourceId: 'dynamodb-orders',
            terraformChanges: [
              { address: 'aws_dynamodb_table.dynamodb-orders', changedFields: [], tfActions: ['delete', 'create'] },
            ],
          },
        ],
        moves: [],
        notes: [],
        uncertain: [],
      };
      await writeFile(
        join(projectDirectory, '.octo', 'archives', COMMIT_ID, `journal.${validateId}.validate.json`),
        JSON.stringify({
          ...HEADER,
          command: 'validate',
          commandId: validateId,
          entries: [{ name: '', payload: { report }, sequence: 1, time: 1, type: 'ValidateModeCompletedEvent' }],
        }),
      );
      const index = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      expect(index.lookup('Runs', 'dataLoss dynamodb-orders')!.map(({ address }) => address)).toEqual([
        `run:${validateId}#data-loss-1`,
      ]);
      expect(index.read(`run:${validateId}#report`).chunk).toMatchObject({
        content: JSON.stringify(report, null, 2),
        summary: 'Validate: 1 resource change(s), 1 terraform change(s), 0 drift (approximate).',
      });
      expect(index.read(`run:${validateId}#change-1`).chunk!.content).toBe(
        JSON.stringify(report.intentChanges[0], null, 2),
      );
    });

    it("should find a commit's graph and its node by their module", async () => {
      const index = (await ProjectKnowledgeUtility.readIndex(projectDirectory, modules))!;

      const hits = index.lookup('Graphs', 'region-module')!;

      expect(hits.map(({ address }) => address)).toEqual([
        `graph:${COMMIT_ID}`,
        `graph:${COMMIT_ID}#region=eu-west-1,account=123456789012,app=shop`,
      ]);
      expect(hits[1].summary).toBe(
        '{"className":"@octo/AwsSingleAzRegion","moduleId":"region-module","nodeName":"region"}',
      );
    });
  });
});
