import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { IJourney, JourneyContext } from './journey.interface.js';

/**
 * Journey 4: octo.yaml written for a static site, which `generate` accepts.
 */
export class StaticSiteGenerateJourney implements IJourney {
  readonly answers = [
    ['/sdk/octo-aws-cdk/class/AwsS3StaticWebsiteServiceModule', '/sdk/octo-aws-cdk/class/AwsCloudFrontServiceModule'],
    ['/docs/using-octo/the-definition-file'],
  ];

  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'static-site');

  readonly name = 'static-site-generate';

  readonly needsLocalstack = false;

  readonly octoInstalled = true;

  readonly prompt =
    'Host this app on AWS with octo: write octo.yaml for it and run generate. Do not validate or apply. Octo is ' +
    'installed. The AWS account is 123456789012, through the default profile, in us-east-1. The site is already ' +
    'built into out/.';

  readonly rubric = [];

  /**
   * {@inheritDoc IJourney.check}
   */
  async check({ workDirectory }: JourneyContext): Promise<string[]> {
    const definitionPath = ['octo.yaml', 'octo.yml'].map((name) => join(workDirectory, name)).find(existsSync);
    if (!definitionPath) {
      return ['No octo.yaml was written.'];
    }

    const failures: string[] = [];
    const definition = readFileSync(definitionPath, 'utf8');
    if (!/AwsS3StaticWebsiteServiceModule|AwsCloudFrontServiceModule/.test(definition)) {
      failures.push('octo.yaml hosts the site on neither the S3 website nor the CloudFront module.');
    }
    if (!/moduleIntent:/.test(definition)) {
      failures.push('octo.yaml gives no module a moduleIntent.');
    }

    // Generate it again here, whatever the agent ran.
    const { exitCode, output } = await JourneyDirectoryUtility.runOcto(workDirectory, ['generate']);
    const outputDirectory = join(workDirectory, '.octo-tf');
    if (exitCode !== 0) {
      failures.push(`generate fails: ${output.trim().split('\n').slice(-3).join(' ').slice(0, 300)}`);
    } else if (!existsSync(outputDirectory) || readdirSync(outputDirectory).length === 0) {
      failures.push('generate wrote no Terraform.');
    }
    return failures;
  }

  /**
   * {@inheritDoc IJourney.setup}
   */
  async setup(): Promise<void> {
    // The built app as the fixture has it, octo installed.
  }
}
