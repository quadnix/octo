import { type Account, AccountSchema, Schema, Validate } from '@quadnix/octo';
import { AwsAccountAnchorSchema } from '../../../anchors/aws-account/aws-account.anchor.schema.js';
import { AwsSingleAzRegionId } from './models/region/index.js';

export { AwsSingleAzRegionId };

/**
 * `AwsSingleAzRegionModuleSchema` is the input schema for the `AwsSingleAzRegionModule` module: a region
 * whose network sits in one availability zone, so traffic between its parts never crosses zones.
 *
 * @group Modules/Region/AwsSingleAzRegion
 *
 * @hideconstructor
 *
 * @see {@link AwsSingleAzRegionModule} to learn more about the `AwsSingleAzRegionModule` module.
 */
export class AwsSingleAzRegionModuleSchema {
  /**
   * The AWS account the region belongs to, from any of the AWS account modules.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsAccountAnchorSchema }], NODE_NAME: 'account' },
      },
    },
    {
      destruct: (value: AwsSingleAzRegionModuleSchema['account']): [AccountSchema] => [value.synth()],
      options: {
        isSchema: { schema: AccountSchema },
      },
    },
  ])
  account = Schema<Account>();

  /**
   * The region's id in octo, e.g. `eu-west-1`. It is part of the context of every node under the
   * region, so changing it later replaces everything in it.
   */
  @Validate({ options: { minLength: 1 } })
  name = Schema<string>();

  /**
   * The availability zone the network sits in, one of {@link AwsSingleAzRegionId}.
   */
  @Validate({ options: { regex: new RegExp(`^(${Object.values(AwsSingleAzRegionId).join('|')})$`) } })
  regionId = Schema<AwsSingleAzRegionId>();

  /**
   * The address range of the region's network (its VPC), e.g. `10.0.0.0/16`, between a /16 and a /28.
   * Every subnet's range lies inside it. Keep it apart from your other networks if they will ever be
   * connected.
   */
  @Validate({ options: { minLength: 1 } })
  vpcCidrBlock = Schema<string>();
}
