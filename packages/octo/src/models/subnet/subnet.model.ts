import type { UnknownModel } from '../../app.type.js';
import { Model } from '../../decorators/model.decorator.js';
import { DiffAction } from '../../functions/diff/diff.js';
import { AModel } from '../model.abstract.js';
import type { Region } from '../region/region.model.js';
import { SubnetSchema, SubnetType } from './subnet.schema.js';

/**
 * A Subnet model is the logical sub-division of the region, e.g. a public and a private subnet.
 * A subnet is often used to isolate parts of your infrastructure with access gates in the front.
 * - A subnet can only belong to one region, but a region can have multiple subnets.
 *
 * @example
 * ```ts
 * const subnet = new Subnet(region, 'my-subnet');
 * subnet.subnetType = SubnetType.PUBLIC;
 * ```
 *
 * @group Models/Subnet
 *
 * @see Definition of [Default Models](/docs/fundamentals/models#default-models).
 */
@Model<Subnet>('@octo', 'subnet', SubnetSchema)
export class Subnet extends AModel<SubnetSchema, Subnet> {
  /**
   * The subnet's id, `<regionId>-<subnetName>`, unique in its account.
   */
  readonly subnetId: string;

  /**
   * The subnet's name, unique in its region, e.g. `private`.
   */
  readonly subnetName: string;

  /**
   * To block/disable intra-network communication within self.
   * When this is set to `true`,
   * any execution within this subnet will not be able to communicate with other executions within the same subnet.
   *
   * @defaultValue `false`
   * @experimental
   */
  get disableSubnetIntraNetwork(): boolean {
    return this.options.disableSubnetIntraNetwork;
  }

  /**
   * @internal
   */
  set disableSubnetIntraNetwork(disableSubnetIntraNetwork: boolean) {
    this.options.disableSubnetIntraNetwork = disableSubnetIntraNetwork;
  }

  /**
   * Whether this subnet is reachable from the internet.
   *
   * @defaultValue {@link SubnetType.PRIVATE}
   */
  get subnetType(): SubnetType {
    return this.options.subnetType;
  }

  /**
   * @internal
   */
  set subnetType(subnetType: SubnetType) {
    this.options.subnetType = subnetType || SubnetType.PRIVATE;
  }

  private options: SubnetSchema['options'] = {
    disableSubnetIntraNetwork: false,
    subnetType: SubnetType.PRIVATE,
  };

  /**
   * @param region The region this subnet belongs to.
   * @param name The name of the subnet. The subnet's ID is derived from the region and this name.
   */
  constructor(region: Region, name: string) {
    super();
    this.subnetId = region.regionId + '-' + name;
    this.subnetName = name;
  }

  /**
   * @internal
   */
  static override async unSynth(
    subnet: SubnetSchema,
    deReferenceContext: (context: string) => Promise<UnknownModel>,
  ): Promise<Subnet> {
    const region = (await deReferenceContext(subnet.region.context)) as Region;
    const newSubnet = new Subnet(region, subnet.subnetName);

    newSubnet.disableSubnetIntraNetwork = subnet.options.disableSubnetIntraNetwork;
    newSubnet.subnetType = subnet.options.subnetType;

    return newSubnet;
  }

  /**
   * @internal
   */
  override setContext(): string | undefined {
    const parents = this.getParents();
    const region = parents['region']?.[0]?.to;
    if (!region) {
      return undefined;
    }
    return [`${(this.constructor as typeof Subnet).NODE_NAME}=${this.subnetId}`, region.getContext()].join(',');
  }

  /**
   * @internal
   */
  override synth(): SubnetSchema {
    const parents = this.getParents();
    const region = parents['region'][0].to as Region;

    return {
      options: { disableSubnetIntraNetwork: this.disableSubnetIntraNetwork, subnetType: this.subnetType },
      region: { context: region.getContext() },
      subnetId: this.subnetId,
      subnetName: this.subnetName,
    };
  }

  /**
   * To update the networking rules of this subnet to allow or deny connectivity from another subnet.
   * The networking rules are uni-directional,
   * i.e. if subnet A can connect to subnet B, then subnet B doesn't automatically connect to subnet A.
   *
   * @param subnet The other subnet.
   * @param allowConnections Set to `true` to allow this and the other subnet to connect.
   * Set to `false` to block this and the other subnet from connecting.
   */
  updateNetworkingRules(subnet: Subnet, allowConnections: boolean): void {
    const siblingDependencies = this.getSiblings('subnet');
    if (!siblingDependencies['subnet']) siblingDependencies['subnet'] = [];
    const subnets = siblingDependencies['subnet'].map((d) => d.to);

    if (allowConnections && !subnets.find((s: Subnet) => s.subnetId === subnet.subnetId)) {
      const { thisToThatDependency } = this.addRelationship(subnet);
      thisToThatDependency.addBehavior('sibling', DiffAction.ADD, 'subnetId', DiffAction.ADD);
      thisToThatDependency.addBehavior('sibling', DiffAction.ADD, 'subnetId', DiffAction.UPDATE);
    } else if (!allowConnections && subnets.find((s: Subnet) => s.subnetId === subnet.subnetId)) {
      this.removeRelationship(subnet);
    }
  }
}
