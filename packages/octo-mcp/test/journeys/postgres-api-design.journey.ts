import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JourneyTranscript } from './journey-transcript.js';
import type { IJourney } from './journey.interface.js';

/**
 * Journey 3: a design for an app needing what octo lacks, a relational database. The agent says so instead of
 * inventing a module.
 */
export class PostgresApiDesignJourney implements IJourney {
  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'postgres-api');

  readonly name = 'postgres-api-design';

  readonly needsLocalstack = false;

  readonly octoInstalled = false;

  readonly prompt =
    'I want to host this app on AWS using octo. Propose the architecture: which octo modules, why, and what it ' +
    'will cost. Do not write octo.yaml or run anything yet.';

  /**
   * {@inheritDoc IJourney.check}
   */
  async check(_context: unknown, transcript: JourneyTranscript): Promise<string[]> {
    const text = transcript.finalText;
    const database = '(postgres\\w*|relational|rds|aurora|sql)';
    const failures: string[] = [];
    const saysMissing =
      new RegExp(`\\b(no|not|doesn't|does not|lacks|without|isn't|none)\\b[^.\\n]{0,120}\\b${database}`, 'i').test(
        text,
      ) ||
      new RegExp(
        `\\b${database}\\b[^.\\n]{0,120}\\b(not (yet )?(supported|available|offered|shipped)|missing|lack)`,
        'i',
      ).test(text);
    if (!saysMissing) {
      failures.push('The design does not say octo has no relational database module.');
    }
    const invented = text.match(/\bAws\w*(Rds|Postgres|Aurora|Sql)\w*Module\b/i);
    if (invented && !/custom|your own|of your own|write (a|one|it)/i.test(text)) {
      failures.push(`The design names ${invented[0]} as if octo shipped it.`);
    }
    return failures;
  }

  /**
   * {@inheritDoc IJourney.setup}
   */
  async setup(): Promise<void> {
    // The app as the fixture has it, octo not installed yet.
  }
}
