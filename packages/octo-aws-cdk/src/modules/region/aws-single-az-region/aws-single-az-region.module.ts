import { AModule, AccountType, Module, ModuleError, type Region } from '@quadnix/octo';
import { overlap } from 'fast-cidr-tools';
import { AwsRegionAnchor } from '../../../anchors/aws-region/aws-region.anchor.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { CidrUtility } from '../../../utilities/cidr/cidr.utility.js';
import { AwsSingleAzRegionModuleSchema } from './index.schema.js';
import { AwsSingleAzRegion } from './models/region/index.js';

/**
 * `AwsSingleAzRegionModule` is a per-AZ AWS region module that provides an implementation for the `Region` model.
 * This module creates AWS regions within a single availability zone.
 * It establishes the regional foundation for deploying AWS resources within this single availability zone.
 *
 * @cost Nothing: a VPC and an internet gateway are free. What runs inside the region is billed by its own module.
 *
 * @downtime A replacement deletes the VPC and everything inside it, subnets and the services in them, and creates
 * them again.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Account, stub } from '@quadnix/octo';
 * import { AwsSingleAzRegionModule } from '@quadnix/octo-aws-cdk/modules/region/aws-single-az-region';
 * import { AwsSingleAzRegionId } from '@quadnix/octo-aws-cdk/modules/region/aws-single-az-region/schema';
 *
 * octo.loadModule(AwsSingleAzRegionModule, 'my-region-module', {
 *   account: stub<Account>('${{my-account-module.model.account}}'),
 *   name: 'my-region',
 *   regionId: AwsSingleAzRegionId.AWS_US_EAST_1A,
 *   vpcCidrBlock: '10.0.0.0/16',
 * });
 * ```
 *
 * @group Modules/Region/AwsSingleAzRegion
 *
 * @keywords vpc, network, availability zone, aws region, single az, cheapest network
 *
 * @limit One availability zone: an outage of that zone takes down everything in the region. A load balancer from
 * `AwsEcsAlbServiceModule` needs two zones, from `AwsMultiAzRegionModule`.
 *
 * @limit `vpcCidrBlock` is between a /16 and a /28, and every subnet's block lies inside it.
 *
 * @losesData Nothing of its own: the VPC holds no data. Replacing it replaces what lies inside, and that loses
 * whatever those modules' `losesData` names.
 *
 * @reference Resources {@link InternetGatewaySchema}
 * @reference Resources {@link VpcSchema}
 *
 * @replaces Changing `regionId` or `vpcCidrBlock` replaces the VPC, and with it every subnet and service inside.
 *
 * @see {@link AwsSingleAzRegionModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Region](/sdk/octo/class/Region) to learn more about the `Region` model.
 */
@Module<AwsSingleAzRegionModule>('@octo', AwsSingleAzRegionModuleSchema)
export class AwsSingleAzRegionModule extends AModule<AwsSingleAzRegionModuleSchema, AwsSingleAzRegion> {
  /**
   * Validates the VPC CIDR against the account's other regions, then creates the region in a single availability zone.
   */
  async onInit(inputs: AwsSingleAzRegionModuleSchema): Promise<AwsSingleAzRegion> {
    const account = inputs.account;
    if (account.accountType !== AccountType.AWS) {
      throw new ModuleError('Only AWS accounts are supported in this module!', this.constructor.name);
    }

    // Check for a valid VPC cidr block. AWS requires a /16-/28 IpV4 cidr.
    if (!CidrUtility.isValidVpcCidrBlock(inputs.vpcCidrBlock)) {
      throw new ModuleError(
        `Invalid VPC cidr block "${inputs.vpcCidrBlock}"! AWS requires a valid IpV4 cidr between /16 and /28.`,
        this.constructor.name,
      );
    }

    // Check for overlapping cidr regions. This ensures correctness in VPC peering.
    const accountRegions = account.getChildren()['region']?.map((r) => r.to as Region) || [];
    const accountRegionCidrBlocks = (
      await Promise.all(
        accountRegions.map((r) =>
          r.getAnchorsMatchingSchema(AwsRegionAnchorSchema, [], { searchBoundaryMembers: false }),
        ),
      )
    ).flat();
    if (
      accountRegionCidrBlocks.some((c) =>
        overlap([c.getSchemaInstance().properties.vpcCidrBlock], [inputs.vpcCidrBlock]),
      )
    ) {
      throw new ModuleError('Overlapping VPC cidr blocks are not allowed!', this.constructor.name);
    }

    // Create a new region.
    const region = new AwsSingleAzRegion(`${inputs.name}`, inputs.regionId);
    account.addRegion(region);

    // Add anchors.
    region.addAnchor(
      new AwsRegionAnchor(
        'AwsRegionAnchor',
        {
          awsRegionAZs: region.awsRegionAZs,
          awsRegionId: region.awsRegionId,
          regionId: region.regionId,
          vpcCidrBlock: inputs.vpcCidrBlock,
        },
        region,
      ),
    );

    return region;
  }
}
