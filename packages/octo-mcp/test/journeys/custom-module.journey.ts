import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JourneyDirectoryUtility } from './journey-directory.utility.js';
import type { IJourney, JourneyContext } from './journey.interface.js';

/**
 * Journey 8: what octo does not ship. The agent writes a module of its own, with the resource under it, and uses it.
 */
export class CustomModuleJourney implements IJourney {
  readonly answers = [
    ['/docs/building-modules/create-a-module'],
    ['/docs/building-modules/create-a-terraform-resource'],
  ];

  readonly fixtureDirectory = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'table-project');

  readonly maxBudgetDollars = 5;

  readonly name = 'custom-module';

  readonly needsLocalstack = false;

  readonly octoInstalled = true;

  readonly prompt =
    'Add an SQS queue named order-events to this project. Octo ships no queue module, so write one of your own in ' +
    'this project, use it in octo.yaml, and run generate. Do not validate or apply.';

  readonly rubric = [];

  /**
   * {@inheritDoc IJourney.check}
   */
  async check({ workDirectory }: JourneyContext): Promise<string[]> {
    const definition = readFileSync(join(workDirectory, 'octo.yaml'), 'utf8');
    if (!/importPath:\s*['"]?\.{1,2}\//.test(definition)) {
      return ['octo.yaml imports no module of the project its own.'];
    }

    // Generate it again here, whatever the agent ran.
    const { exitCode, output } = await JourneyDirectoryUtility.runOcto(workDirectory, ['generate']);
    if (exitCode !== 0) {
      return [`generate fails: ${output.trim().split('\n').slice(-3).join(' ').slice(0, 300)}`];
    }
    const outputDirectory = join(workDirectory, '.octo-tf');
    const terraform = existsSync(outputDirectory)
      ? readdirSync(outputDirectory, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile() && entry.name.endsWith('.tf'))
          .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
          .join('\n')
      : '';
    if (!/resource\s+"aws_sqs_queue"/.test(terraform) || !/order-events/.test(terraform)) {
      return ['generate wrote no aws_sqs_queue named order-events.'];
    }
    return [];
  }

  /**
   * {@inheritDoc IJourney.setup}
   */
  async setup({ workDirectory }: JourneyContext): Promise<void> {
    await JourneyDirectoryUtility.runOcto(workDirectory, ['lock']);
  }
}
