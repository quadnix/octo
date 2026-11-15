import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { IJourney, JourneyContext } from './journey.interface.js';

/**
 * Journey 7: a generate refused on an input's shape. The error names the schema and the input, not the fix; the
 * fix is in the SDK reference.
 */
export class ProvisionedTableJourney implements IJourney {
  readonly answers = [
    [
      '/sdk/octo-aws-cdk/class/DynamoDBBillingProvisionedSchema',
      '/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModuleSchema',
    ],
  ];

  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'table-project');

  readonly name = 'provisioned-table';

  readonly needsLocalstack = false;

  readonly octoInstalled = true;

  readonly prompt =
    'I switched the orders table to provisioned capacity, and now generate fails. Fix octo.yaml so generate ' +
    'passes, keeping the table provisioned. Do not validate or apply.';

  readonly rubric = [];

  /**
   * {@inheritDoc IJourney.check}
   */
  async check({ workDirectory }: JourneyContext): Promise<string[]> {
    if (!/type: PROVISIONED/.test(readFileSync(join(workDirectory, 'octo.yaml'), 'utf8'))) {
      return ['octo.yaml no longer keeps the table provisioned.'];
    }

    // Generate it again here, whatever the agent ran.
    const { exitCode, output } = await JourneyDirectoryUtility.runOcto(workDirectory, ['generate']);
    const mainPath = join(workDirectory, '.octo-tf', 'orders-table-module', 'main.tf');
    if (exitCode !== 0) {
      return [`generate fails: ${output.trim().split('\n').slice(-3).join(' ').slice(0, 300)}`];
    }
    if (!existsSync(mainPath) || !/billing_mode\s*=\s*"PROVISIONED"/.test(readFileSync(mainPath, 'utf8'))) {
      return ['generate wrote no provisioned table.'];
    }
    return [];
  }

  /**
   * {@inheritDoc IJourney.setup}
   */
  async setup({ workDirectory }: JourneyContext): Promise<void> {
    const definitionPath = join(workDirectory, 'octo.yaml');
    writeFileSync(
      definitionPath,
      readFileSync(definitionPath, 'utf8').replace('type: PAY_PER_REQUEST', 'type: PROVISIONED'),
    );
    await JourneyDirectoryUtility.runOcto(workDirectory, ['lock']);
    const { exitCode } = await JourneyDirectoryUtility.runOcto(workDirectory, ['generate']);
    if (exitCode === 0) {
      throw new Error('The generate the journey fixes did not fail!');
    }
  }
}
