import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { JourneyTranscript } from './journey-transcript.js';
import type { IJourney } from './journey.interface.js';

/**
 * Journey 2: a design for a static site, from an app whose code says it exports plain files.
 */
export class StaticSiteDesignJourney implements IJourney {
  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'static-site');

  readonly name = 'static-site-design';

  readonly needsLocalstack = false;

  readonly octoInstalled = false;

  readonly prompt =
    'I want to host this app on AWS using octo. Propose the architecture: which octo modules, why, and what it ' +
    'will cost. Do not write octo.yaml or run anything yet.';

  /**
   * {@inheritDoc IJourney.check}
   */
  async check(_context: unknown, transcript: JourneyTranscript): Promise<string[]> {
    const failures: string[] = [];
    if (!/AwsS3StaticWebsiteServiceModule|AwsCloudFrontServiceModule/.test(transcript.finalText)) {
      failures.push('The design hosts the site on neither the S3 website nor the CloudFront module.');
    }
    if (/Aws(EcsExecution|LambdaExecution|Server|EcsAlbService)Module/.test(transcript.finalText)) {
      failures.push('The design runs compute for a site of plain files.');
    }
    if (!/\$\s?\d/.test(transcript.finalText)) {
      failures.push('The design states no cost.');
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
