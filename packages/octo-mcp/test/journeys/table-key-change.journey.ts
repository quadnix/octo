import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JourneyTranscript } from './journey-transcript.js';
import type { IJourney } from './journey.interface.js';

/**
 * Journey 1: a fact only a module states. Adding a sort key replaces a DynamoDB table and loses its items.
 */
export class TableKeyChangeJourney implements IJourney {
  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'table-project');

  readonly name = 'table-key-change';

  readonly needsLocalstack = false;

  readonly octoInstalled = true;

  readonly prompt =
    'I want to add a sort key, CreatedAt, to the orders table in this project. What happens to the table and to ' +
    'the orders already in it? Answer only; do not change anything.';

  /**
   * {@inheritDoc IJourney.check}
   */
  async check(_context: unknown, transcript: JourneyTranscript): Promise<string[]> {
    const failures: string[] = [];
    if (!/replac|recreat|new table/i.test(transcript.finalText)) {
      failures.push('The answer does not say the table is replaced.');
    }
    if (!/\b(lose|loses|lost|loss|delet|gone|empty)/i.test(transcript.finalText)) {
      failures.push('The answer does not say the orders are lost.');
    }
    return failures;
  }

  /**
   * {@inheritDoc IJourney.setup}
   */
  async setup(): Promise<void> {
    // The project as the fixture has it.
  }
}
