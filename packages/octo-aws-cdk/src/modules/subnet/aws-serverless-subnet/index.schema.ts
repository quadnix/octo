import { type Region, RegionSchema, Schema, Validate } from '@quadnix/octo';
import { AwsServerlessRegionAnchorSchema } from '../../../anchors/aws-region/aws-serverless-region.anchor.schema.js';

/**
 * `AwsServerlessSubnetModuleSchema` is the input schema for the `AwsServerlessSubnetModule` module: the
 * one subnet of a serverless region, always named `default`.
 *
 * @group Modules/Subnet/AwsServerlessSubnet
 *
 * @hideconstructor
 *
 * @see {@link AwsServerlessSubnetModule} to learn more about the `AwsServerlessSubnetModule` module.
 */
export class AwsServerlessSubnetModuleSchema {
  /**
   * The serverless region this subnet covers, from `AwsServerlessRegionModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsServerlessRegionAnchorSchema }], NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsServerlessSubnetModuleSchema['region']): [RegionSchema] => [value.synth()],
      options: {
        isSchema: { schema: RegionSchema },
      },
    },
  ])
  region = Schema<Region>();
}
