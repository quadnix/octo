import { type Region, RegionSchema, Schema, Validate } from '@quadnix/octo';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';

/**
 * `AwsEcsEnvironmentModuleSchema` is the input schema for the `AwsEcsEnvironmentModule` module: an
 * environment in a region with a network, and the environment variables every execution in it gets.
 *
 * @group Modules/Environment/AwsEcsEnvironment
 *
 * @hideconstructor
 *
 * @see {@link AwsEcsEnvironmentModule} to learn more about the `AwsEcsEnvironmentModule` module.
 */
export class AwsEcsEnvironmentModuleSchema {
  /**
   * The name of the environment, e.g. `qa` or `production`. It is part of the ECS cluster's name.
   */
  @Validate({ options: { minLength: 1 } })
  environmentName = Schema<string>();

  /**
   * Environment variables passed to every execution in this environment. A key is two or more letters,
   * digits or underscores; a value is not empty.
   */
  @Validate([
    {
      destruct: (value: Record<string, string>): string[] => Object.keys(value),
      options: { regex: /^\w{2,}\b$/ },
    },
    {
      destruct: (value: Record<string, string>): string[] => Object.values(value),
      options: { regex: /^.+$/ },
    },
  ])
  environmentVariables? = Schema<Record<string, string>>({});

  /**
   * The region this environment is in, from `AwsSingleAzRegionModule` or `AwsMultiAzRegionModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsRegionAnchorSchema }], NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsEcsEnvironmentModuleSchema['region']): [RegionSchema] => [value.synth()],
      options: {
        isSchema: { schema: RegionSchema },
      },
    },
  ])
  region = Schema<Region>();
}
