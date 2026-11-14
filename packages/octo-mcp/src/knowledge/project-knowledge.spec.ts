import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectKnowledge } from './project-knowledge.js';

const COMMIT_ID = '1767225600000-0a1b2c3d';
const COMMAND_ID = '1767225610000-1b2c3d4e';

const HEADER = { command: 'apply', commandId: COMMAND_ID, host: 'laptop', startedAt: 1767225610000, version: 1 };

describe('ProjectKnowledge UT', () => {
  let projectDirectory: string;

  beforeEach(async () => {
    projectDirectory = await mkdtemp(join(tmpdir(), 'octo-mcp-project-knowledge-'));
    const archiveDirectory = join(projectDirectory, '.octo', 'archives', COMMIT_ID);
    await mkdir(archiveDirectory, { recursive: true });
    await writeFile(
      join(projectDirectory, 'octo.yaml'),
      'settings:\n  stateProvider:\n    type: LocalStateProvider\n    statePath: .octo\n',
    );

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
          {
            process: 1,
            sequence: 3,
            stream: 'stdout',
            text:
              'STDOUT [region-module] terraform: aws_vpc.vpc-shop: Refreshing state...\n' +
              'STDOUT [receipts-module] terraform: aws_s3_bucket.bucket-shop-receipts: Creating...\n' +
              'ERROR  [receipts-module] terraform: │ Error: creating S3 Bucket (shop-receipts): BucketAlreadyExists\n' +
              'ERROR  [receipts-module] terraform: │ \n' +
              'ERROR  [receipts-module] terraform: ╵\n',
            time: 3,
            type: 'output',
          },
        ],
      }),
    );

    // The commit that sealed the run, which records no finish of its own.
    const commitCommandId = '1767225620000-2c3d4e5f';
    await writeFile(
      join(archiveDirectory, `journal.${commitCommandId}.commit.json`),
      JSON.stringify({
        ...HEADER,
        command: 'commit',
        commandId: commitCommandId,
        entries: [
          { name: '', payload: {}, sequence: 1, time: 1, type: 'CommitModeCompletedEvent' },
          { name: '', payload: {}, sequence: 2, time: 2, type: 'AppUnlockingEvent' },
        ],
        startedAt: 1767225620000,
      }),
    );

    // The graph the commit before it left, with the region's intent.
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
            'region-module': {
              className: '@octo/AwsSingleAzRegionModule',
              inputs: {},
              intent: 'Serves EU customers, whose data stays in the EU.',
            },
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
      expect(await ProjectKnowledge.readIndex(join(projectDirectory, '.octo'))).toBeUndefined();
    });

    it('should map each module of the newest commit with its intent and nodes, then the commits and commands', async () => {
      const { map } = (await ProjectKnowledge.readIndex(projectDirectory))!;

      expect(map).toContain(
        '- region-module (AwsSingleAzRegionModule): Serves EU customers, whose data stays in the EU.\n' +
          `  - graph:${COMMIT_ID}#region=eu-west-1,account=123456789012,app=shop — region`,
      );
      expect(map).toContain(`- graph:${COMMIT_ID} — Committed: 1 models from 1 modules.`);
      expect(map).toContain(`- run:${COMMAND_ID} — apply ${COMMAND_ID} (failed): Error: Terraform exited with 1!`);
      expect(map).toContain('commit 1767225620000-2c3d4e5f (sealed the run)');
    });

    it('should map no modules from a run released without a commit, and say so of its graph', async () => {
      await rm(join(projectDirectory, '.octo', 'archives', COMMIT_ID, 'journal.1767225620000-2c3d4e5f.commit.json'));

      const index = (await ProjectKnowledge.readIndex(projectDirectory))!;

      expect(index.map).toContain('Nothing is committed yet.');
      expect(index.map).toContain(`- graph:${COMMIT_ID} — Released without a commit: 1 models from 1 modules.`);
    });

    it('should find the error a module printed, in a chunk of its own', async () => {
      const index = (await ProjectKnowledge.readIndex(projectDirectory))!;

      const [hit] = index.search('bucket already exists', 1);

      expect(hit).toEqual({
        address: `run:${COMMAND_ID}#receipts-module-error-1`,
        source: 'run',
        summary: 'Error: creating S3 Bucket (shop-receipts): BucketAlreadyExists',
        title: `apply ${COMMAND_ID} › receipts-module › Error: creating S3 Bucket (shop-receipts): BucketAlreadyExists`,
      });
    });

    it('should list a command with its Terraform output by module under it', async () => {
      const index = (await ProjectKnowledge.readIndex(projectDirectory))!;

      const { children, chunk } = index.read(`run:${COMMAND_ID}`);

      expect(chunk!.content).toContain('- Error: Terraform exited with 1!\nNext step: Fix it, then apply.');
      expect(children.map(({ address }) => address)).toEqual([
        `run:${COMMAND_ID}#region-module`,
        `run:${COMMAND_ID}#receipts-module`,
        `run:${COMMAND_ID}#receipts-module-error-1`,
      ]);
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
      const index = (await ProjectKnowledge.readIndex(projectDirectory))!;

      expect(index.search('will this lose data', 1)[0].address).toBe(`run:${validateId}#data-loss-1`);
      expect(index.read(`run:${validateId}#change-1`).chunk!.content).toBe(
        'orders-module will replace dynamodb-orders: KeySchema is force-new on aws_dynamodb_table.\n' +
          '- delete+create aws_dynamodb_table.dynamodb-orders',
      );
    });

    it("should find a node of a commit's graph by its module's intent", async () => {
      const index = (await ProjectKnowledge.readIndex(projectDirectory))!;

      const [hit] = index.search('why is there a region for EU customers', 1);

      expect(hit.address).toBe(`graph:${COMMIT_ID}#region=eu-west-1,account=123456789012,app=shop`);
      expect(hit.summary).toBe('Serves EU customers, whose data stays in the EU.');
    });
  });
});
