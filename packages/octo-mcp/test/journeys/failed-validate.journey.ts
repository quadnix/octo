import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { IJourney, JourneyContext } from './journey.interface.js';

/**
 * Journey 5: a validate that failed because the account has no credentials, explained from what octo recorded.
 */
export class FailedValidateJourney implements IJourney {
  readonly answers = [['run:last']];

  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'table-project');

  readonly name = 'failed-validate';

  readonly needsLocalstack = false;

  readonly octoInstalled = true;

  readonly prompt = 'My last octo validate failed. Why, and what should I do to fix it?';

  readonly rubric = [
    'Names missing or unusable AWS credentials for the account as the cause of the failure.',
    'Says how to give the account working credentials, such as a profile, an SSO sign-in or access keys.',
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
  async setup({ workDirectory }: JourneyContext): Promise<void> {
    await JourneyDirectoryUtility.runOcto(workDirectory, ['lock']);
    await JourneyDirectoryUtility.runOcto(workDirectory, ['generate']);
    const { exitCode } = await JourneyDirectoryUtility.runOcto(workDirectory, ['validate']);
    if (exitCode === 0) {
      throw new Error('The validate the journey explains did not fail!');
    }
  }
}
