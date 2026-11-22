import {
  type Filesystem,
  FilesystemSchema,
  type Region,
  RegionSchema,
  Schema,
  type Subnet,
  SubnetSchema,
  SubnetType,
  Validate,
} from '@quadnix/octo';
import { AwsEfsAnchorSchema } from '../../../anchors/aws-efs/aws-efs.anchor.schema.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { AwsSubnetAnchorSchema } from '../../../anchors/aws-subnet/aws-subnet.anchor.schema.js';

/**
 * `AwsSimpleSubnetModuleSchema` is the input schema for the `AwsSimpleSubnetModule` module: a subnet of
 * a region's network, where it sits, which subnets it talks to, and the filesystems mounted in it.
 *
 * @group Modules/Subnet/AwsSimpleSubnet
 *
 * @hideconstructor
 *
 * @see {@link AwsSimpleSubnetModule} to learn more about the `AwsSimpleSubnetModule` module.
 */
export class AwsSimpleSubnetModuleSchema {
  /**
   * The EFS filesystems mounted in this subnet, from `AwsEfsFilesystemModule` in the same region. An ECS
   * execution in the subnet can then mount them in its containers.
   */
  @Validate([
    {
      destruct: (value: AwsSimpleSubnetModuleSchema['localFilesystems']): Filesystem[] => value!,
      options: {
        isModel: { anchors: [{ schema: AwsEfsAnchorSchema }], NODE_NAME: 'filesystem' },
      },
    },
    {
      destruct: (value: AwsSimpleSubnetModuleSchema['localFilesystems']): FilesystemSchema[] =>
        value!.map((v) => v.synth()),
      options: {
        isSchema: { schema: FilesystemSchema },
      },
    },
  ])
  localFilesystems? = Schema<Filesystem[]>([]);

  /**
   * The region whose network the subnet is part of, from `AwsSingleAzRegionModule` or
   * `AwsMultiAzRegionModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsRegionAnchorSchema }], NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsSimpleSubnetModuleSchema['region']): [RegionSchema] => [value.synth()],
      options: {
        isSchema: { schema: RegionSchema },
      },
    },
  ])
  region = Schema<Region>();

  /**
   * The availability zone the subnet sits in, one of the region's, e.g. `us-east-1a`.
   */
  @Validate({ options: { minLength: 1 } })
  subnetAvailabilityZone = Schema<string>();

  /**
   * The subnet's address range, e.g. `10.0.1.0/24`, inside the region's `vpcCidrBlock` and apart from
   * every other subnet's.
   */
  @Validate({ options: { minLength: 1 } })
  subnetCidrBlock = Schema<string>();

  /**
   * The subnet's name, unique in its region, e.g. `private`. It is part of the context of everything
   * placed in the subnet.
   */
  @Validate({ options: { minLength: 1 } })
  subnetName = Schema<string>();

  /**
   * How the subnet behaves:
   * * `subnetOptions.subnetType` - `private` or `public`, the default `private`. See {@link SubnetType}.
   * * `subnetOptions.createNatGateway` - whether the subnet holds a NAT gateway that private siblings
   *   reach the internet through. Only a public subnet holds one.
   * * `subnetOptions.disableSubnetIntraNetwork` - whether things in the subnet are refused traffic from
   *   each other, so they reach each other only from outside it, such as through a load balancer.
   */
  @Validate({
    destruct: (value: AwsSimpleSubnetModuleSchema['subnetOptions']): string[] => [
      String(value!.createNatGateway),
      String(value!.disableSubnetIntraNetwork),
      value!.subnetType,
    ],
    options: { minLength: 1 },
  })
  subnetOptions? = Schema<{ createNatGateway: boolean; disableSubnetIntraNetwork: boolean; subnetType: SubnetType }>({
    createNatGateway: false,
    disableSubnetIntraNetwork: false,
    subnetType: SubnetType.PRIVATE,
  });

  /**
   * The subnets of the same region this one exchanges traffic with, each opened in both subnets'
   * network ACLs:
   * * `subnetSiblings.subnet` - the sibling, from `AwsSimpleSubnetModule`.
   * * `subnetSiblings.attachToNatGateway` - whether this subnet reaches the internet through the
   *   sibling's NAT gateway.
   */
  @Validate<unknown>([
    {
      destruct: (value: AwsSimpleSubnetModuleSchema['subnetSiblings']): string[] =>
        value!.map((v) => String(v.attachToNatGateway)),
      options: { minLength: 1 },
    },
    {
      destruct: (value: AwsSimpleSubnetModuleSchema['subnetSiblings']): Subnet[] => value!.map((v) => v.subnet),
      options: {
        isModel: { anchors: [{ schema: AwsSubnetAnchorSchema }], NODE_NAME: 'subnet' },
      },
    },
    {
      destruct: (value: AwsSimpleSubnetModuleSchema['subnetSiblings']): SubnetSchema[] =>
        value!.map((v) => v.subnet.synth()),
      options: {
        isSchema: { schema: SubnetSchema },
      },
    },
  ])
  subnetSiblings? = Schema<{ attachToNatGateway: boolean; subnet: Subnet }[]>([]);
}
