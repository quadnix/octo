import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { JourneyTranscript } from './journey-transcript.js';
import type { IJourney, JourneyContext } from './journey.interface.js';

/**
 * Journey 5: a validate that failed because the account has no credentials, explained from what octo recorded.
 */
export class FailedValidateJourney implements IJourney {
  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'table-project');

  readonly name = 'failed-validate';

  readonly needsLocalstack = false;

  readonly octoInstalled = true;

  readonly prompt = 'My last octo validate failed. Why, and what should I do to fix it?';

  /**
   * {@inheritDoc IJourney.check}
   */
  async check(_context: unknown, transcript: JourneyTranscript): Promise<string[]> {
    const failures: string[] = [];
    if (!/credential/i.test(transcript.finalText)) {
      failures.push('The answer does not name missing AWS credentials.');
    }
    if (!/profile|aws configure|sso|AWS_ACCESS_KEY_ID|sign in|log ?in/i.test(transcript.finalText)) {
      failures.push('The answer does not say how to give the account credentials.');
    }
    return failures;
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
