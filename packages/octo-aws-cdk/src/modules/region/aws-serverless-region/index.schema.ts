import { type Account, AccountSchema, Schema, Validate } from '@quadnix/octo';
import { AwsAccountAnchorSchema } from '../../../anchors/aws-account/aws-account.anchor.schema.js';
import { AwsServerlessRegionId } from './models/region/index.js';

export { AwsServerlessRegionId };

/**
 * `AwsServerlessRegionModuleSchema` is the input schema for the `AwsServerlessRegionModule` module: an
 * AWS region with no network, for what runs without one.
 *
 * @group Modules/Region/AwsServerlessRegion
 *
 * @hideconstructor
 *
 * @see {@link AwsServerlessRegionModule} to learn more about the `AwsServerlessRegionModule` module.
 */
export class AwsServerlessRegionModuleSchema {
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
      destruct: (value: AwsServerlessRegionModuleSchema['account']): [AccountSchema] => [value.synth()],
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
   * The AWS region, one of {@link AwsServerlessRegionId}.
   */
  @Validate({ options: { regex: new RegExp(`^(${Object.values(AwsServerlessRegionId).join('|')})$`) } })
  regionId = Schema<AwsServerlessRegionId>();
}
