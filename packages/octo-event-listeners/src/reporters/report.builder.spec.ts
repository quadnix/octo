import { DiffAction, type DiffMetadata } from '@quadnix/octo';
import { ReportBuilder } from './report.builder.js';
import type { RunObservation } from './report.model.js';

type ValidateReport = NonNullable<RunObservation['validate']>;

/**
 * A model diff with only the fields the builder reads.
 */
function modelDiff({
  action,
  field = 'name',
  nodeContext,
  outputs = [],
  reason,
}: {
  action: DiffAction;
  field?: string;
  nodeContext: string;
  outputs?: string[];
  reason?: string;
}): DiffMetadata {
  return {
    action,
    diff: { reason },
    field,
    node: { getContext: () => nodeContext },
    outputs: Object.fromEntries(outputs.map((context, index) => [index, { getContext: () => context }])),
  } as unknown as DiffMetadata;
}

function emptyValidateReport(overrides: Partial<ValidateReport> = {}): ValidateReport {
  return {
    attributedChanges: [],
    confidence: 'exact',
    dataLoss: [],
    drift: [],
    failures: [],
    intentChanges: [],
    moves: [],
    notes: [],
    uncertain: [],
    ...overrides,
  };
}

function observation(overrides: Partial<RunObservation> = {}): RunObservation {
  return {
    appName: 'test-app',
    durationInMs: 1200,
    mode: 'validate',
    modelTransaction: [],
    startedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('ReportBuilder UT', () => {
  describe('buildReport()', () => {
    describe('when nothing changed', () => {
      it('should report a clean outcome with no stories', () => {
        const report = ReportBuilder.buildReport(observation({ validate: emptyValidateReport() }));

        expect(report.outcome).toBe('clean');
        expect(report.stories).toHaveLength(0);
        expect(report.headline).toBe('Your intent and your infrastructure already agree. Nothing to do.');
      });
    });

    describe('when intent creates a resource', () => {
      const subject = (): ReturnType<typeof ReportBuilder.buildReport> =>
        ReportBuilder.buildReport(
          observation({
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.ADD,
                  field: 'serviceId',
                  nodeContext: 'service=my-site,app=test-app',
                  outputs: ['@octo/s3-website=bucket-site'],
                }),
              ],
            ],
            validate: emptyValidateReport({
              confidence: 'approximate',
              intentChanges: [
                {
                  moduleId: 'website-module',
                  octoAction: DiffAction.ADD,
                  resourceContext: '@octo/s3-website=bucket-site',
                  resourceId: 'bucket-site',
                  terraformChanges: [
                    { address: 'aws_s3_bucket.site', changedFields: [], tfActions: ['create'] },
                    { address: 'aws_s3_bucket_policy.site', changedFields: [], tfActions: ['create'] },
                  ],
                },
              ],
            }),
          }),
        );

      it('should build one story titled after the thing the user changed', () => {
        const report = subject();

        expect(report.stories).toHaveLength(1);
        expect(report.stories[0].title).toBe('added service=my-site');
        expect(report.stories[0].isDerived).toBe(false);
      });

      it('should take the story module from the resources under it', () => {
        expect(subject().stories[0].moduleId).toBe('website-module');
      });

      it('should nest the resource and its terraform addresses under that story', () => {
        const [story] = subject().stories;

        expect(story.resources).toHaveLength(1);
        expect(story.resources[0].resourceId).toBe('bucket-site');
        expect(story.resources[0].terraform.map((row) => row.address)).toEqual([
          'aws_s3_bucket.site',
          'aws_s3_bucket_policy.site',
        ]);
      });

      it('should count the blast radius from terraform', () => {
        const report = subject();

        expect(report.totals.create).toBe(2);
        expect(report.outcome).toBe('changes');
        expect(report.confidence).toBe('approximate');
      });
    });

    describe('when a resource is replaced', () => {
      const subject = (): ReturnType<typeof ReportBuilder.buildReport> =>
        ReportBuilder.buildReport(
          observation({
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.UPDATE,
                  field: 'cluster',
                  nodeContext: 'server=api,app=test-app',
                  outputs: ['@octo/ecs-service=api'],
                }),
              ],
            ],
            validate: emptyValidateReport({
              attributedChanges: [
                {
                  address: 'aws_ecs_task_definition.api',
                  causeKind: 'identity-changed',
                  causeResourceId: 'api',
                  moduleId: 'ecs-module',
                  tfActions: ['create', 'delete'],
                },
              ],
              intentChanges: [
                {
                  moduleId: 'ecs-module',
                  octoAction: DiffAction.REPLACE,
                  reason: 'cluster is force-new on aws_ecs_service; moving the service recreates it',
                  resourceContext: '@octo/ecs-service=api',
                  resourceId: 'api',
                  terraformChanges: [
                    { address: 'aws_ecs_service.api', changedFields: [], tfActions: ['create', 'delete'] },
                  ],
                },
              ],
            }),
          }),
        );

      it("carries the resource author's reason onto the resource", () => {
        const [story] = subject().stories;

        expect(story.resources[0].reason).toBe(
          'cluster is force-new on aws_ecs_service; moving the service recreates it',
        );
        expect(story.resources[0].kind).toBe('recreate');
      });

      it('should attach a cascade under the resource that caused it, explaining why', () => {
        const [story] = subject().stories;
        const cascade = story.resources[0].terraform.find((row) => row.address === 'aws_ecs_task_definition.api');

        expect(cascade).toBeDefined();
        expect(cascade!.kind).toBe('recreate');
        expect(cascade!.explanation).toBe('references "api", whose identity changed, so this is recreated with it');
      });

      it('should not file an explained cascade as drift', () => {
        const report = subject();

        expect(report.drift).toHaveLength(0);
        expect(report.outcome).toBe('changes');
        expect(report.totals.recreate).toBe(2);
      });

      it('should warn about destruction in the headline', () => {
        expect(subject().headline).toContain('destroys or replaces 2 things');
      });
    });

    describe('when terraform changes nothing in intent explains', () => {
      const subject = (): ReturnType<typeof ReportBuilder.buildReport> =>
        ReportBuilder.buildReport(
          observation({
            validate: emptyValidateReport({
              drift: [{ address: 'aws_s3_bucket.orphan', moduleId: 'website-module', tfActions: ['create'] }],
              uncertain: [
                {
                  address: 'aws_ecs_service.api',
                  moduleId: 'ecs-module',
                  reason: 'planned against a mocked output',
                  tfActions: ['update'],
                },
              ],
            }),
          }),
        );

      it('should report drift as the outcome', () => {
        const report = subject();

        expect(report.outcome).toBe('drift');
        expect(report.drift).toHaveLength(1);
        expect(report.drift[0].address).toBe('aws_s3_bucket.orphan');
      });

      it('should say so in the headline, rather than reporting an all-clear', () => {
        // Drift produces no stories by definition — intent did not change, which is what makes it
        // drift — and the headline used to read "Nothing to do." off exactly that.
        expect(subject().headline).toBe(
          '1 change to your infrastructure is not explained by anything in your intent — start there.',
        );
      });

      it('should not count drift or uncertain changes as something the user did', () => {
        expect(subject().totals).toEqual({ create: 0, delete: 0, other: 0, recreate: 0, update: 0 });
      });

      it('should keep uncertain changes out of drift, with their reason', () => {
        const report = subject();

        expect(report.uncertain).toHaveLength(1);
        expect(report.uncertain[0].reason).toBe('planned against a mocked output');
        expect(report.drift.map((entry) => entry.address)).not.toContain('aws_ecs_service.api');
      });
    });

    describe('when the change only updates things', () => {
      it('should count the updates in the headline instead of trailing off', () => {
        const report = ReportBuilder.buildReport(
          observation({
            validate: emptyValidateReport({
              intentChanges: [
                {
                  moduleId: 'dynamodb-service-module',
                  octoAction: DiffAction.UPDATE,
                  resourceContext: '@octo/dynamodb=accounts',
                  resourceId: 'accounts',
                  terraformChanges: [
                    {
                      address: 'aws_dynamodb_table.accounts',
                      changedFields: [{ field: 'global_secondary_index', from: '2 item(s)', to: '1 item(s)' }],
                      tfActions: ['update'],
                    },
                  ],
                },
              ],
            }),
          }),
        );

        expect(report.headline).toContain('That updates 1 thing in place.');
      });

      it('should carry the changed arguments onto the address, so two opposite edits differ', () => {
        const report = ReportBuilder.buildReport(
          observation({
            validate: emptyValidateReport({
              intentChanges: [
                {
                  moduleId: 'dynamodb-service-module',
                  octoAction: DiffAction.UPDATE,
                  resourceContext: '@octo/dynamodb=accounts',
                  resourceId: 'accounts',
                  terraformChanges: [
                    {
                      address: 'aws_dynamodb_table.accounts',
                      changedFields: [{ field: 'global_secondary_index', from: '1 item(s)', to: '2 item(s)' }],
                      tfActions: ['update'],
                    },
                  ],
                },
              ],
            }),
          }),
        );

        expect(report.stories[0].resources[0].terraform[0].changedFields).toEqual([
          { field: 'global_secondary_index', from: '1 item(s)', to: '2 item(s)' },
        ]);
      });
    });

    describe('when intent changes a resource that already exists', () => {
      it('should title the story after what its resources do, not the model diff', () => {
        const report = ReportBuilder.buildReport(
          observation({
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.ADD,
                  field: 'serviceId',
                  nodeContext: 'service=my-table,app=test-app',
                  outputs: ['@octo/dynamodb=table-my-table'],
                }),
              ],
            ],
            validate: emptyValidateReport({
              intentChanges: [
                {
                  moduleId: 'table-module',
                  octoAction: DiffAction.UPDATE,
                  resourceContext: '@octo/dynamodb=table-my-table',
                  resourceId: 'table-my-table',
                  terraformChanges: [
                    { address: 'aws_dynamodb_table.my_table', changedFields: [], tfActions: ['update'] },
                  ],
                },
              ],
            }),
          }),
        );

        expect(report.stories[0].title).toBe('changed service=my-table');
        expect(report.headline).toBe('You changed service=my-table. That updates 1 thing in place.');
      });
    });

    describe('when an external resource is succeeded by one holding its name', () => {
      it("attaches the old placeholder's destroy under the successor, saying it takes over", () => {
        const report = ReportBuilder.buildReport(
          observation({
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.ADD,
                  nodeContext: 'image=api,app=test-app',
                  outputs: ['@octo/ecr-image-tag=tag-new'],
                }),
              ],
            ],
            validate: emptyValidateReport({
              attributedChanges: [
                {
                  address: 'null_resource.tag-old',
                  causeKind: 'succeeded',
                  causeResourceId: 'tag-new',
                  moduleId: 'image-module',
                  tfActions: ['delete'],
                },
              ],
              intentChanges: [
                {
                  moduleId: 'image-module',
                  octoAction: DiffAction.UPDATE,
                  resourceContext: '@octo/ecr-image-tag=tag-new',
                  resourceId: 'tag-new',
                  terraformChanges: [{ address: 'null_resource.tag-new', changedFields: [], tfActions: ['create'] }],
                },
              ],
            }),
          }),
        );

        expect(report.drift).toHaveLength(0);
        expect(report.stories[0].resources[0].terraform.find((row) => row.address === 'null_resource.tag-old')).toEqual(
          {
            address: 'null_resource.tag-old',
            changedFields: [],
            explanation: '"tag-new" takes over what this held, so only this address is destroyed',
            kind: 'delete',
          },
        );
      });
    });

    describe('when octo wants a change terraform plans nothing for', () => {
      const subject = (): ReturnType<typeof ReportBuilder.buildReport> =>
        ReportBuilder.buildReport(
          observation({
            validate: emptyValidateReport({
              confidence: 'approximate',
              intentChanges: [
                {
                  moduleId: 'backend-server-module',
                  octoAction: DiffAction.REPLACE,
                  reason: 'name is force-new on aws_iam_role; a change recreates the role',
                  resourceContext: '@octo/iam-role=ServerRole',
                  resourceId: 'ServerRole',
                  terraformChanges: [],
                },
              ],
            }),
          }),
        );

      it('should mark the card, rather than printing a rebuild above four zero counters', () => {
        expect(subject().stories[0].terraformPlannedNothing).toBe(true);
      });

      it('should say so in the headline instead of trailing off after the title', () => {
        expect(subject().headline).toContain('Terraform plans no infrastructure change for it');
      });
    });

    describe('when a folder could not be planned', () => {
      it('should report failure and say the report is incomplete', () => {
        const report = ReportBuilder.buildReport(
          observation({
            validate: emptyValidateReport({
              failures: [{ message: 'terraform plan exited 1', moduleId: 'ecs-module' }],
            }),
          }),
        );

        expect(report.outcome).toBe('failed');
        expect(report.headline).toBe('Terraform could not plan 1 folder(s), so this report is incomplete.');
      });
    });

    describe('when the mode itself failed', () => {
      it('should put the error first in failures', () => {
        const report = ReportBuilder.buildReport(observation({ error: 'state provider unreachable' }));

        expect(report.outcome).toBe('failed');
        expect(report.failures[0].message).toBe('state provider unreachable');
      });
    });

    describe('when no intent change explains a resource', () => {
      /**
       * A module removed from intent: no model diff remains, only the resource's own deletion.
       */
      const deletedBucket = (
        terraformChanges: { address: string; changedFields: []; tfActions: string[] }[],
      ): RunObservation =>
        observation({
          validate: emptyValidateReport({
            intentChanges: [
              {
                moduleId: 's3-website-service-module',
                octoAction: DiffAction.DELETE,
                resourceContext: '@octo/s3-website=bucket-site',
                resourceId: 'bucket-site',
                terraformChanges,
              },
            ],
          }),
        });

      it('should group the orphans into a derived card named after their module', () => {
        const report = ReportBuilder.buildReport(
          deletedBucket([{ address: 'aws_s3_bucket.site', changedFields: [], tfActions: ['delete'] }]),
        );

        expect(report.stories).toHaveLength(1);
        expect(report.stories[0].isDerived).toBe(true);
        expect(report.stories[0].title).toBe('removed s3-website-service-module');
        expect(report.stories[0].resources[0].terraform).toEqual([
          { address: 'aws_s3_bucket.site', changedFields: [], kind: 'delete' },
        ]);
      });

      it('should show no terraform change when the plan mentioned none, rather than inventing one', () => {
        const report = ReportBuilder.buildReport(deletedBucket([]));

        expect(report.stories[0].resources[0].terraform).toEqual([]);
        expect(report.totals).toEqual({ create: 0, delete: 0, other: 0, recreate: 0, update: 0 });
      });
    });

    describe('in commit mode', () => {
      it("describes what was applied from commit's own record, since there is no plan", () => {
        const report = ReportBuilder.buildReport(
          observation({
            commit: {
              emptiedModuleIds: [],
              resources: [
                {
                  action: DiffAction.ADD,
                  moduleId: 'website-module',
                  previousTerraformAddresses: [],
                  resourceContext: '@octo/s3-website=bucket-site',
                  resourceId: 'bucket-site',
                  terraformAddresses: ['aws_s3_bucket.site'],
                  unchangedTerraformAddresses: [],
                },
              ],
              responses: [
                {
                  key: 'arn',
                  previousValue: undefined,
                  resourceContext: '@octo/s3-website=bucket-site',
                  value: 'arn:x',
                },
              ],
              warnings: [],
            },
            mode: 'commit',
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.ADD,
                  field: 'serviceId',
                  nodeContext: 'service=my-site,app=test-app',
                  outputs: ['@octo/s3-website=bucket-site'],
                }),
              ],
            ],
          }),
        );

        expect(report.mode).toBe('commit');
        expect(report.stories[0].title).toBe('added service=my-site');
        expect(report.stories[0].resources[0].terraform).toEqual([
          { address: 'aws_s3_bucket.site', changedFields: [], kind: 'create' },
        ]);
        expect(report.headline).toContain('That created 1 new thing.');
        expect(report.commit?.responses).toHaveLength(1);
      });

      it('should mark what an updated resource gained or lost since the last commit', () => {
        const report = ReportBuilder.buildReport(
          observation({
            commit: {
              emptiedModuleIds: [],
              resources: [
                {
                  action: DiffAction.UPDATE,
                  moduleId: 'server-module',
                  previousTerraformAddresses: ['aws_iam_role.role', 'aws_iam_policy.old'],
                  resourceContext: '@octo/iam-role=role',
                  resourceId: 'role',
                  terraformAddresses: ['aws_iam_role.role', 'aws_iam_policy.logs'],
                  unchangedTerraformAddresses: [],
                },
              ],
              responses: [],
              warnings: [],
            },
            mode: 'commit',
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.ADD,
                  nodeContext: 'server=api,app=test-app',
                  outputs: ['@octo/iam-role=role'],
                }),
              ],
            ],
          }),
        );

        expect(report.stories[0].resources[0].terraform).toEqual([
          { address: 'aws_iam_role.role', changedFields: [], kind: 'update' },
          { address: 'aws_iam_policy.logs', changedFields: [], kind: 'create' },
          { address: 'aws_iam_policy.old', changedFields: [], kind: 'delete' },
        ]);
      });

      it('should leave out an address the apply did not change', () => {
        const report = ReportBuilder.buildReport(
          observation({
            commit: {
              emptiedModuleIds: [],
              resources: [
                {
                  action: DiffAction.UPDATE,
                  moduleId: 'site-module',
                  previousTerraformAddresses: ['aws_cloudfront_distribution.site', 'aws_s3_object.index'],
                  resourceContext: '@octo/cloudfront=site',
                  resourceId: 'site',
                  terraformAddresses: ['aws_cloudfront_distribution.site', 'aws_s3_object.index'],
                  unchangedTerraformAddresses: ['aws_s3_object.index'],
                },
              ],
              responses: [],
              warnings: [],
            },
            mode: 'commit',
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.UPDATE,
                  nodeContext: 'service=site,app=test-app',
                  outputs: ['@octo/cloudfront=site'],
                }),
              ],
            ],
          }),
        );

        expect(report.stories[0].resources[0].terraform).toEqual([
          { address: 'aws_cloudfront_distribution.site', changedFields: [], kind: 'update' },
        ]);
        expect(report.totals.update).toBe(1);
      });
    });

    describe('noise filtering', () => {
      it('should ignore parent-pointer updates, which are bookkeeping rather than intent', () => {
        const report = ReportBuilder.buildReport(
          observation({
            modelTransaction: [
              [
                modelDiff({
                  action: DiffAction.UPDATE,
                  field: 'parent',
                  nodeContext: 'service=my-site,app=test-app',
                  outputs: ['@octo/s3-website=bucket-site'],
                }),
                modelDiff({ action: DiffAction.VALIDATE, nodeContext: 'service=my-site,app=test-app' }),
              ],
            ],
            validate: emptyValidateReport({
              intentChanges: [
                {
                  moduleId: 'website-module',
                  octoAction: DiffAction.ADD,
                  resourceContext: '@octo/s3-website=bucket-site',
                  resourceId: 'bucket-site',
                  terraformChanges: [],
                },
              ],
            }),
          }),
        );

        // Neither diff earns a story, so the resource falls through to the derived module card.
        expect(report.stories.every((story) => story.isDerived)).toBe(true);
      });
    });
  });
});
