import { type Account, AccountSchema, Schema, Validate } from '@quadnix/octo';
import { AwsAccountAnchorSchema } from '../../../anchors/aws-account/aws-account.anchor.schema.js';
import { AwsMultiAzRegionId } from './models/region/index.js';

export { AwsMultiAzRegionId };

/**
 * `AwsMultiAzRegionModuleSchema` is the input schema for the `AwsMultiAzRegionModule` module: a region
 * whose network spans several availability zones of one AWS region.
 *
 * @group Modules/Region/AwsMultiAzRegion
 *
 * @hideconstructor
 *
 * @see {@link AwsMultiAzRegionModule} to learn more about the `AwsMultiAzRegionModule` module.
 */
export class AwsMultiAzRegionModuleSchema {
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
      destruct: (value: AwsMultiAzRegionModuleSchema['account']): [AccountSchema] => [value.synth()],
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
   * The availability zones the network spans, each one of {@link AwsMultiAzRegionId}, all in one AWS
   * region.
   */
  @Validate([
    {
      options: { minLength: 1 },
    },
    {
      destruct: (value: AwsMultiAzRegionModuleSchema['regionIds']): AwsMultiAzRegionId[] => value,
      options: { regex: new RegExp(`^(${Object.values(AwsMultiAzRegionId).join('|')})$`) },
    },
  ])
  regionIds = Schema<AwsMultiAzRegionId[]>();

  /**
   * The address range of the region's network (its VPC), e.g. `10.0.0.0/16`, between a /16 and a /28.
   * Every subnet's range lies inside it. Keep it apart from your other networks if they will ever be
   * connected.
   */
  @Validate({ options: { minLength: 1 } })
  vpcCidrBlock = Schema<string>();
}
