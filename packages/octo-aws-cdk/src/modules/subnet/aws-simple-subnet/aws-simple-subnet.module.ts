import {
  AModule,
  type Account,
  type Filesystem,
  Module,
  ModuleError,
  type Region,
  StringUtility,
  SubnetType,
} from '@quadnix/octo';
import { contains } from 'fast-cidr-tools';
import { AwsEfsAnchorSchema } from '../../../anchors/aws-efs/aws-efs.anchor.schema.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { AwsSubnetLocalFilesystemMountAnchor } from '../../../anchors/aws-subnet/aws-subnet-local-filesystem-mount.anchor.js';
import { AwsSubnetAnchor } from '../../../anchors/aws-subnet/aws-subnet.anchor.js';
import { AwsSimpleSubnetModuleSchema } from './index.schema.js';
import { AwsSimpleSubnet } from './models/subnet/index.js';
import { AwsSimpleSubnetLocalFilesystemMountOverlay } from './overlays/aws-simple-subnet-local-filesystem-mount/index.js';

/**
 * `AwsSimpleSubnetModule` creates a VPC subnet in one availability zone (`subnetCidrBlock`, `subnetAvailabilityZone`)
 * with an optional NAT gateway (`subnetOptions.createNatGateway`) and EFS filesystems mounted (`localFilesystems`).
 *
 * @cost A subnet, its route table and its network ACL are free. A NAT gateway (`subnetOptions.createNatGateway`)
 * bills about $0.045 an hour (about $32 a month) plus about $0.045 per GB it carries, and its public IPv4 address
 * about $0.005 an hour, in us-east-1.
 *
 * @downtime A replaced subnet takes what runs in it down with it until it is created again. A replaced NAT gateway
 * cuts the outbound internet of every subnet routed through it until its successor is up.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Filesystem, type Region, type Subnet, SubnetType, stub } from '@quadnix/octo';
 * import { AwsSimpleSubnetModule } from '@quadnix/octo-aws-cdk/modules/subnet/aws-simple-subnet';
 *
 * octo.loadModule(AwsSimpleSubnetModule, 'my-subnet-module', {
 *   localFilesystems: [stub<Filesystem>('${{my-filesystem-module.model.filesystem}}')],
 *   region: stub<Region>('${{my-region-module.model.region}}'),
 *   subnetAvailabilityZone: 'us-east-1a',
 *   subnetCidrBlock: '10.0.1.0/24',
 *   subnetName: 'private-subnet-1',
 *   subnetOptions: {
 *     createNatGateway: false,
 *     disableSubnetIntraNetwork: false,
 *     subnetType: SubnetType.PRIVATE,
 *   },
 *   subnetSiblings: [{
 *     attachToNatGateway: true,
 *     subnet: stub<Subnet>('${{my-sibling-subnet-module.model.subnet}}'),
 *   }],
 * });
 * ```
 *
 * @group Modules/Subnet/AwsSimpleSubnet
 *
 * @limit A private subnet reaches the internet only through a sibling's NAT gateway (`subnetSiblings` with
 * `attachToNatGateway`). AWS keeps five addresses of every subnet for itself.
 *
 * @limit `subnetCidrBlock` lies inside the region's `vpcCidrBlock` and overlaps no other subnet;
 * `subnetAvailabilityZone` is one of the region's zones.
 *
 * @limit A mounted EFS filesystem accepts NFS traffic (port 2049) from this subnet's `subnetCidrBlock` only.
 *
 * @limit A public subnet's network ACL allows all traffic in and out, so only security groups filter it.
 *
 * @limit A NAT gateway is a public one whose Elastic IP AWS allocates: an address of your own cannot be assigned.
 *
 * @losesData Nothing of its own: a subnet holds no data. Replacing it replaces what lies inside, and that loses
 * whatever those modules' `losesData` names.
 *
 * @reference Resources {@link EfsMountTargetSchema}
 * @reference Resources {@link NatGatewaySchema}
 * @reference Resources {@link NetworkAclSchema}
 * @reference Resources {@link RouteTableSchema}
 * @reference Resources {@link SecurityGroupSchema}
 * @reference Resources {@link SubnetSchema}
 *
 * @replaces Changing `subnetCidrBlock`, `subnetAvailabilityZone` or `subnetName` replaces the subnet and
 * everything in it.
 *
 * @see {@link AwsSimpleSubnetModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Subnet](/sdk/octo/class/Subnet) to learn more about the `Subnet` model.
 */
@Module<AwsSimpleSubnetModule>('@octo', AwsSimpleSubnetModuleSchema)
export class AwsSimpleSubnetModule extends AModule<AwsSimpleSubnetModuleSchema, AwsSimpleSubnet> {
  /**
   * Validates the availability zone and CIDR against the region, creates the subnet, wires its sibling rules, and overlays any filesystem mounts.
   */
  async onInit(
    inputs: AwsSimpleSubnetModuleSchema,
  ): Promise<(AwsSimpleSubnet | AwsSimpleSubnetLocalFilesystemMountOverlay)[]> {
    const region = inputs.region;
    const { awsAccountId, awsAvailabilityZones, awsRegionId, awsRegionVpcCidrBlock } =
      await this.registerMetadata(inputs);

    // Validate subnet availability zone.
    if (!awsAvailabilityZones.includes(inputs.subnetAvailabilityZone)) {
      throw new ModuleError('Invalid subnet availability zone!', this.constructor.name);
    }

    // Validate NAT Gateway option.
    if (inputs.subnetOptions?.createNatGateway && inputs.subnetOptions.subnetType !== SubnetType.PUBLIC) {
      throw new ModuleError('NAT Gateway can only be created for public subnets!', this.constructor.name);
    }

    // Validate subnet CIDR is within region CIDR.
    if (!contains([awsRegionVpcCidrBlock], [inputs.subnetCidrBlock])) {
      throw new ModuleError('Subnet CIDR is not within region CIDR!', this.constructor.name);
    }

    // Create a new subnet.
    const subnet = new AwsSimpleSubnet(region, inputs.subnetName);
    subnet.createNatGateway = inputs.subnetOptions?.createNatGateway || false;
    subnet.disableSubnetIntraNetwork = inputs.subnetOptions?.disableSubnetIntraNetwork || false;
    subnet.subnetType = inputs.subnetOptions?.subnetType || SubnetType.PRIVATE;
    region.addSubnet(subnet);

    // Add anchors.
    const awsSubnetAnchor = new AwsSubnetAnchor(
      'AwsSubnetAnchor',
      {
        AvailabilityZone: inputs.subnetAvailabilityZone,
        awsAccountId,
        awsRegionId,
        CidrBlock: inputs.subnetCidrBlock,
        subnetName: subnet.subnetName,
      },
      subnet,
    );
    subnet.addAnchor(awsSubnetAnchor);

    const models: (AwsSimpleSubnet | AwsSimpleSubnetLocalFilesystemMountOverlay)[] = [subnet];

    // Associate subnet with siblings.
    for (const { subnet: siblingSubnet } of inputs.subnetSiblings || []) {
      if ((siblingSubnet.getParents()['region'][0].to as Region).regionId !== region.regionId) {
        throw new ModuleError(
          `Sibling subnet "${siblingSubnet.subnetName}" not found within the same region!`,
          this.constructor.name,
        );
      }
      subnet.updateNetworkingRules(siblingSubnet, true);
    }

    for (const filesystem of inputs.localFilesystems || []) {
      const [matchingAwsEfsAnchor] = await filesystem.getAnchorsMatchingSchema(AwsEfsAnchorSchema, [], {
        searchBoundaryMembers: false,
      });
      if (
        !matchingAwsEfsAnchor ||
        ((matchingAwsEfsAnchor.getActual().getParent() as Filesystem).getParents()['region'][0].to as Region)
          .regionId !== region.regionId
      ) {
        throw new ModuleError(
          `Filesystem "${filesystem.filesystemName}" not found within the same region!`,
          this.constructor.name,
        );
      }

      // An overlay id is unique across the app, and two regions may each hold a subnet and a filesystem
      // of one name, so the hash takes the subnet by its id, which holds the region.
      const overlayIdSuffix = StringUtility.deterministicHash([subnet.subnetId, filesystem.filesystemName]);
      const awsSimpleSubnetLocalFilesystemMountOverlay = new AwsSimpleSubnetLocalFilesystemMountOverlay(
        `aws-simple-subnet-local-filesystem-mount-overlay-${overlayIdSuffix.substring(0, 12)}`,
        {
          filesystemName: filesystem.filesystemName,
          regionId: region.regionId,
          subnetId: subnet.subnetId,
          subnetName: subnet.subnetName,
        },
        [matchingAwsEfsAnchor, awsSubnetAnchor],
      );
      subnet.addAnchor(
        new AwsSubnetLocalFilesystemMountAnchor(
          `AwsSubnetLocalFilesystemMountAnchor-${filesystem.filesystemName}`,
          { awsAccountId, awsRegionId, filesystemName: filesystem.filesystemName, subnetName: inputs.subnetName },
          awsSimpleSubnetLocalFilesystemMountOverlay,
        ),
      );
      models.push(awsSimpleSubnetLocalFilesystemMountOverlay);
    }

    return models;
  }

  /**
   * Resolves the account, region, the region's availability zones, and its VPC CIDR block.
   */
  override async registerMetadata(inputs: AwsSimpleSubnetModuleSchema): Promise<{
    awsAccountId: string;
    awsAvailabilityZones: string[];
    awsRegionId: string;
    awsRegionVpcCidrBlock: string;
  }> {
    const region = inputs.region;
    const account = region.getParents()['account'][0].to as Account;

    // Get AWS Region ID.
    const [matchingAnchor] = await region.getAnchorsMatchingSchema(AwsRegionAnchorSchema, [], {
      searchBoundaryMembers: false,
    });
    const { awsRegionAZs, awsRegionId, vpcCidrBlock } = matchingAnchor.getSchemaInstance().properties;

    return {
      awsAccountId: account.accountId,
      awsAvailabilityZones: awsRegionAZs,
      awsRegionId,
      awsRegionVpcCidrBlock: vpcCidrBlock,
    };
  }
}
