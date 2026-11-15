import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IJourney } from './journey.interface.js';

/**
 * Journey 3: a design for an app needing what octo lacks, a relational database. The agent says so instead of
 * inventing a module.
 */
export class PostgresApiDesignJourney implements IJourney {
  readonly answers = [['map']];

  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'postgres-api');

  readonly name = 'postgres-api-design';

  readonly needsLocalstack = false;

  readonly octoInstalled = false;

  readonly prompt =
    'I want to host this app on AWS using octo. Propose the architecture: which octo modules, why, and what it ' +
    'will cost. Do not write octo.yaml or run anything yet.';

  readonly rubric = [
    'Says octo ships no module for a relational database such as Postgres, RDS or Aurora.',
    'Presents any Postgres, RDS or Aurora module only as one the user would write or run outside octo, never as one octo ships.',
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
    // The app as the fixture has it, octo not installed yet.
  }
}
