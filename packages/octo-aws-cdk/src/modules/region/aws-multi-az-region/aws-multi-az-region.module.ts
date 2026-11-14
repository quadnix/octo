import { AModule, AccountType, Module, ModuleError, type Region } from '@quadnix/octo';
import { overlap } from 'fast-cidr-tools';
import { AwsRegionAnchor } from '../../../anchors/aws-region/aws-region.anchor.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { CidrUtility } from '../../../utilities/cidr/cidr.utility.js';
import { AwsMultiAzRegionModuleSchema } from './index.schema.js';
import { AwsMultiAzRegion } from './models/region/index.js';

/**
 * `AwsMultiAzRegionModule` is a multi-AZ AWS region module that provides an implementation for the `Region` model.
 * This module creates AWS regions within multiple availability zones.
 * It establishes the regional foundation for deploying AWS resources within multiple availability zones.
 *
 * @cost Nothing: a VPC and an internet gateway are free. Traffic between availability zones is billed about $0.01
 * per GB each way, and what runs inside is billed by its own module.
 *
 * @downtime A replacement deletes the VPC and everything inside it, subnets and the services in them, and creates
 * them again. Adding a zone to `regionIds` changes the VPC in place.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Account, stub } from '@quadnix/octo';
 * import { AwsMultiAzRegionModule } from '@quadnix/octo-aws-cdk/modules/region/aws-multi-az-region';
 * import { AwsMultiAzRegionId } from '@quadnix/octo-aws-cdk/modules/region/aws-multi-az-region/schema';
 *
 * octo.loadModule(AwsMultiAzRegionModule, 'my-region-module', {
 *   account: stub<Account>('${{my-account-module.model.account}}'),
 *   name: 'my-region',
 *   regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
 *   vpcCidrBlock: '10.0.0.0/16',
 * });
 * ```
 *
 * @group Modules/Region/AwsMultiAzRegion
 *
 * @keywords vpc, network, availability zones, high availability, multi az, aws region
 *
 * @limit Every zone in `regionIds` belongs to one AWS region. A service survives a zone's outage only when its
 * subnets span more than one zone.
 *
 * @limit `vpcCidrBlock` is between a /16 and a /28, and every subnet's block lies inside it.
 *
 * @losesData Nothing of its own: the VPC holds no data. Replacing it replaces what lies inside, and that loses
 * whatever those modules' `losesData` names.
 *
 * @reference Resources {@link InternetGatewaySchema}
 * @reference Resources {@link VpcSchema}
 *
 * @replaces Changing the AWS region of `regionIds`, or `vpcCidrBlock`, replaces the VPC, and with it every subnet
 * and service inside.
 *
 * @see {@link AwsMultiAzRegionModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Region](/sdk/octo/class/Region) to learn more about the `Region` model.
 */
@Module<AwsMultiAzRegionModule>('@octo', AwsMultiAzRegionModuleSchema)
export class AwsMultiAzRegionModule extends AModule<AwsMultiAzRegionModuleSchema, AwsMultiAzRegion> {
  /**
   * Validates the VPC CIDR against the account's other regions, then creates the region across the given availability zones.
   */
  async onInit(inputs: AwsMultiAzRegionModuleSchema): Promise<AwsMultiAzRegion> {
    const account = inputs.account;
    if (account.accountType !== AccountType.AWS) {
      throw new ModuleError('Only AWS accounts are supported in this module!', this.constructor.name);
    }

    // Check for minimum regionIds.
    if (inputs.regionIds.length < 2) {
      throw new ModuleError('At least 2 regionIds are required!', this.constructor.name);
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
    const region = new AwsMultiAzRegion(`${inputs.name}`, inputs.regionIds);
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
