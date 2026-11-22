import { type Region, RegionSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `AwsEcrImageModuleSchema` is the input schema for the `AwsEcrImageModule` module: an image's name, and
 * the regions it has a repository in.
 *
 * @group Modules/Image/AwsEcrImage
 *
 * @hideconstructor
 *
 * @see {@link AwsEcrImageModule} to learn more about the `AwsEcrImageModule` module.
 */
export class AwsEcrImageModuleSchema {
  /**
   * The group the image belongs to, such as your company or product, e.g. `shop`. The repository is
   * named `<imageFamily>/<imageName>`.
   */
  @Validate({ options: { minLength: 1 } })
  imageFamily = Schema<string>();

  /**
   * The image's name within its family, e.g. `checkout`.
   */
  @Validate({ options: { minLength: 1 } })
  imageName = Schema<string>();

  /**
   * How many images each repository keeps, the newest by push time. ECR expires older ones itself,
   * so a retired tag stays to roll back to until this many newer ones were published. Count every
   * tag still deployed from the repository.
   */
  @Validate({ options: { minLength: 1 } })
  imageTagsToKeep? = Schema<number>(5);

  /**
   * The regions the image has a repository in, one each, from any of the AWS region modules. An
   * execution runs the image only from a repository in its own region.
   */
  @Validate([
    {
      options: { minLength: 1 },
    },
    {
      destruct: (value: AwsEcrImageModuleSchema['regions']): Region[] => value,
      options: {
        isModel: { NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsEcrImageModuleSchema['regions']): RegionSchema[] => value.map((v) => v.synth()),
      options: {
        isSchema: { schema: RegionSchema },
      },
    },
  ])
  regions = Schema<Region[]>();
}
