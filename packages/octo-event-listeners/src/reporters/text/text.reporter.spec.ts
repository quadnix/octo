import { type OctoReport, ReportModel, type ReportStory } from '../report.model.js';
import { TextReporter } from './text.reporter.js';

function report(overrides: Partial<OctoReport> = {}): OctoReport {
  return {
    app: 'test-app',
    dataLoss: [],
    drift: [],
    durationInMs: 1200,
    failures: [],
    finishedAt: 1_786_761_271_000,
    headline: 'You changed dynamodb-service-module.',
    mode: 'validate',
    moves: [],
    notes: [],
    outcome: 'changes',
    startedAt: 1_786_761_270_000,
    stories: [],
    terraformInMs: 0,
    totals: ReportModel.emptyTotals(),
    uncertain: [],
    ...overrides,
  };
}

function story(overrides: Partial<ReportStory> = {}): ReportStory {
  return {
    id: 'intent-0',
    isDerived: false,
    kind: 'update',
    resources: [],
    terraformPlannedNothing: false,
    title: 'changed service=dynamodb',
    totals: ReportModel.emptyTotals(),
    ...overrides,
  };
}

describe('TextReporter UT', () => {
  describe('renderReportText()', () => {
    it('should lead with the app, the mode, the outcome and the headline', () => {
      const text = TextReporter.renderReportText(report({ confidence: 'exact' }));

      expect(text).toContain('test-app — octo validate — changes (exact)');
      expect(text).toContain('You changed dynamodb-service-module.');
    });

    it('should report the counters, including drift', () => {
      const text = TextReporter.renderReportText(
        report({
          drift: [{ address: 'aws_nat_gateway.nat-1', kind: 'create', moduleId: 'vpc-module' }],
          totals: { ...ReportModel.emptyTotals(), create: 3, delete: 1 },
        }),
      );

      expect(text).toContain('+ 3 create');
      expect(text).toContain('- 1 destroy');
      expect(text).toContain('⚠ 1 drift');
    });

    it('should name terraform time apart from the mode duration', () => {
      expect(TextReporter.renderReportText(report({ durationInMs: 2, terraformInMs: 253_000 }))).toContain(
        '2ms octo · 253.0s terraform',
      );
    });

    describe('the arguments terraform plans to change', () => {
      const withField = (from: string | undefined, to: string | undefined): string =>
        TextReporter.renderReportText(
          report({
            stories: [
              story({
                resources: [
                  {
                    kind: 'update',
                    resourceContext: '@octo/dynamodb=dynamodb-table',
                    resourceId: 'dynamodb-table',
                    terraform: [
                      {
                        address: 'aws_dynamodb_table.dynamodb-table',
                        changedFields: [{ field: 'global_secondary_index.#', from, to }],
                        kind: 'update',
                      },
                    ],
                  },
                ],
              }),
            ],
          }),
        );

      it('should name the argument and both values', () => {
        expect(withField('0', '1')).toContain('global_secondary_index.#: 0 → 1');
      });

      it('should distinguish an added index from a removed one', () => {
        expect(withField('0', '1')).not.toBe(withField('1', '0'));
      });

      it('should write a missing side as a dash', () => {
        expect(withField(undefined, 'by-email')).toContain('global_secondary_index.#: - → by-email');
      });
    });

    it('should say when octo and terraform disagree', () => {
      const text = TextReporter.renderReportText(
        report({ stories: [story({ kind: 'recreate', terraformPlannedNothing: true })] }),
      );

      expect(text).toContain("terraform's plan touches none of its addresses");
    });

    it('should show a committed resource alone, with no addresses and no plan wording', () => {
      const text = TextReporter.renderReportText(
        report({
          mode: 'commit',
          stories: [
            story({
              kind: 'update',
              resources: [
                { kind: 'update', resourceContext: 'bucket-1-context', resourceId: 'bucket-1', terraform: [] },
              ],
            }),
          ],
        }),
      );

      expect(text).toContain('~ bucket-1');
      expect(text).not.toContain('no infrastructure change');
      expect(text).not.toContain('addresses');
    });

    it('should mark a story no intent change explained', () => {
      expect(TextReporter.renderReportText(report({ stories: [story({ isDerived: true })] }))).toContain(
        'grouped by module',
      );
    });

    it('should render drift with the advice to act on it', () => {
      const text = TextReporter.renderReportText(
        report({
          drift: [{ address: 'aws_route_table_association.rt-assoc', kind: 'delete', moduleId: 'vpc-module' }],
          outcome: 'drift',
        }),
      );

      expect(text).toContain('DRIFT — nothing in your intent explains this');
      expect(text).toContain('- aws_route_table_association.rt-assoc  [vpc-module]');
      expect(text).toContain('run apply to bring it back in line with your intent');
    });

    it('should never present an uncertain entry as drift', () => {
      const text = TextReporter.renderReportText(
        report({
          uncertain: [
            {
              address: 'aws_lb_listener.alb',
              kind: 'update',
              moduleId: 'alb-module',
              reason: 'planned against a placeholder',
            },
          ],
        }),
      );

      expect(text).toContain('UNCERTAIN');
      expect(text).not.toContain('DRIFT');
    });

    it('should lead with a failure, because everything below it is incomplete', () => {
      const text = TextReporter.renderReportText(
        report({ failures: [{ message: 'Error: boom', moduleId: 'module-a' }], outcome: 'failed' }),
      );

      expect(text.indexOf('FAILURES')).toBeLessThan(text.indexOf('WHAT WILL CHANGE'));
      expect(text).toContain('[module-a] Error: boom');
    });

    it('should warn that an approximate report can understate and overstate', () => {
      expect(TextReporter.renderReportText(report({ confidence: 'approximate' }))).toContain('overstate drift');
    });

    it('should say a commit had no plan to read', () => {
      expect(TextReporter.renderReportText(report({ mode: 'commit' }))).toContain('there is no plan to read');
    });

    it('should list modules that no longer render anything, and the values that moved', () => {
      const text = TextReporter.renderReportText(
        report({
          commit: {
            emptiedModuleIds: ['old-website-module'],
            resources: [],
            responses: [{ key: 'arn', previousValue: 'arn:old', resourceContext: '@octo/s3=b', value: 'arn:new' }],
            warnings: [],
          } as never,
          mode: 'commit',
        }),
      );

      expect(text).toContain('MODULES THAT NO LONGER RENDER ANYTHING');
      expect(text).toContain('old-website-module');
      expect(text).toContain('@octo/s3=b arn: arn:old → arn:new');
    });

    it('should list the destroys that lose data, and the resources moving between module folders', () => {
      const text = TextReporter.renderReportText(
        report({
          dataLoss: [
            {
              address: 'aws_efs_file_system.efs-1',
              message:
                'Terraform plans to destroy "aws_efs_file_system.efs-1", and the data resource "efs-1" holds is lost with it.',
              moduleId: 'efs-module',
              resourceId: 'efs-1',
            },
          ],
          moves: [{ fromModuleId: 'region-east', moduleId: 'region-us-east', resourceId: 'vpc-1' }],
        }),
      );

      expect(text).toContain('DATA LOSS — destroying these loses the data they hold');
      expect(text).toContain('[efs-module] Terraform plans to destroy "aws_efs_file_system.efs-1"');
      expect(text).toContain('MOVED BETWEEN MODULE FOLDERS — their terraform state moves with them');
      expect(text).toContain('vpc-1: region-east → region-us-east');
    });

    it('should omit every section that has no rows', () => {
      const text = TextReporter.renderReportText(report());

      expect(text).not.toContain('DRIFT');
      expect(text).not.toContain('UNCERTAIN');
      expect(text).not.toContain('FAILURES');
      expect(text).not.toContain('NOTES');
    });
  });
});
