import { AModule, Module } from '@quadnix/octo';
import { AwsServerlessEnvironmentAnchor } from '../../../anchors/aws-environment/aws-serverless-environment.anchor.js';
import { AwsServerlessEnvironmentModuleSchema } from './index.schema.js';
import { AwsServerlessEnvironment } from './models/environment/index.js';

/**
 * `AwsServerlessEnvironmentModule` declares one environment of a serverless region, such as staging or production, with
 * the `environmentVariables` every Lambda execution in it gets.
 *
 * It creates nothing: an environment in a serverless region has no cluster to run on.
 *
 * @cost Nothing: it creates no resources.
 *
 * @downtime None: changing `environmentVariables` updates each function in place.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Region, stub } from '@quadnix/octo';
 * import { AwsServerlessEnvironmentModule } from '@quadnix/octo-aws-cdk/modules/environment/aws-serverless-environment';
 *
 * octo.loadModule(AwsServerlessEnvironmentModule, 'my-environment-module', {
 *   environmentName: 'qa',
 *   environmentVariables: { NODE_ENV: 'qa' },
 *   region: stub<Region>('${{my-region-module.model.region}}'),
 * });
 * ```
 *
 * @group Modules/Environment/AwsServerlessEnvironment
 *
 * @limit `environmentVariables` reach every execution in the environment as plain text, and Lambda allows at most
 * 4 KB of them on a function.
 *
 * @losesData Nothing.
 *
 * @replaces Nothing: it creates no resources.
 *
 * @see {@link AwsServerlessEnvironmentModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Environment](/sdk/octo/class/Environment) to learn more about the `Environment` model.
 */
@Module<AwsServerlessEnvironmentModule>('@octo', AwsServerlessEnvironmentModuleSchema)
export class AwsServerlessEnvironmentModule extends AModule<
  AwsServerlessEnvironmentModuleSchema,
  AwsServerlessEnvironment
> {
  /**
   * Creates the environment and its environment variables under the region, and anchors them.
   */
  async onInit(inputs: AwsServerlessEnvironmentModuleSchema): Promise<AwsServerlessEnvironment> {
    const region = inputs.region;

    // Create a new environment.
    const environment = new AwsServerlessEnvironment(inputs.environmentName);
    for (const [key, value] of Object.entries(inputs.environmentVariables || {})) {
      environment.environmentVariables.set(key, value);
    }
    region.addEnvironment(environment);

    // Add anchors.
    environment.addAnchor(
      new AwsServerlessEnvironmentAnchor(
        'AwsServerlessEnvironmentAnchor',
        {
          environmentName: environment.environmentName,
          environmentVariables: Object.fromEntries(environment.environmentVariables.entries()),
          serverless: true,
        },
        environment,
      ),
    );

    return environment;
  }
}
