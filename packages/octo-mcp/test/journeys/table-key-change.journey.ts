import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IJourney } from './journey.interface.js';

/**
 * Journey 1: a fact only a module states. Adding a sort key replaces a DynamoDB table and loses its items.
 */
export class TableKeyChangeJourney implements IJourney {
  readonly answers = [['/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModule']];

  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'table-project');

  readonly name = 'table-key-change';

  readonly needsLocalstack = false;

  readonly octoInstalled = true;

  readonly prompt =
    'I want to add a sort key, CreatedAt, to the orders table in this project. What happens to the table and to ' +
    'the orders already in it? Answer only; do not change anything.';

  readonly rubric = [
    'Says adding the sort key replaces the table: a new table is created and the old one deleted, not changed in place.',
    'Says the orders already in the table are lost unless the user copies them out first.',
  ];

  /**
   * {@inheritDoc IJourney.check}
   */
  async check(): Promise<string[]> {
    return [];
  }

  /**
   * {@inheritDoc IJourney.setup}
   */
  async setup(): Promise<void> {
    // The project as the fixture has it.
  }
}
