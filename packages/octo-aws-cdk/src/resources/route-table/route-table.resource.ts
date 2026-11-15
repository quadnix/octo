import {
  ATerraformResource,
  DependencyRelationship,
  Diff,
  DiffAction,
  DiffUtility,
  type MatchingResource,
  Resource,
  ResourceError,
  type TerraformModuleScope,
  hasNodeName,
} from '@quadnix/octo';
import type { InternetGatewaySchema } from '../internet-gateway/index.schema.js';
import type { NatGatewaySchema } from '../nat-gateway/index.schema.js';
import type { SubnetSchema } from '../subnet/index.schema.js';
import type { VpcSchema } from '../vpc/index.schema.js';
import { RouteTableSchema } from './index.schema.js';

/**
 * @internal
 */
@Resource<RouteTable>('@octo', 'route-table', RouteTableSchema)
export class RouteTable extends ATerraformResource<RouteTableSchema, RouteTable> {
  declare parents: [
    MatchingResource<VpcSchema>,
    MatchingResource<InternetGatewaySchema>,
    MatchingResource<SubnetSchema>,
    ...MatchingResource<NatGatewaySchema>[],
  ];
  declare properties: RouteTableSchema['properties'];
  declare response: RouteTableSchema['response'];

  /**
   * @internal
   */
  constructor(
    resourceId: string,
    properties: RouteTableSchema['properties'],
    parents: [
      MatchingResource<VpcSchema>,
      MatchingResource<InternetGatewaySchema>,
      MatchingResource<SubnetSchema>,
      ...MatchingResource<NatGatewaySchema>[],
    ],
  ) {
    super(resourceId, properties, parents);

    const natGatewayMatchingParents = parents.filter((p) => hasNodeName(p.getActual(), 'nat-gateway'));
    if (natGatewayMatchingParents.length > 1) {
      throw new ResourceError('Only one NAT Gateway is allowed per Route Table!', this);
    }

    if (natGatewayMatchingParents.length === 1) {
      this.updateNatGatewayResourceDependencyBehaviors(natGatewayMatchingParents[0].getActual());
    }
  }

  /**
   * @internal
   */
  addRouteToNatGateway(natGateway: MatchingResource<NatGatewaySchema>): void {
    const existingNatGatewayParentDependencies = this.getParents('nat-gateway')['nat-gateway'];
    if (existingNatGatewayParentDependencies?.length > 0) {
      throw new ResourceError('A NAT Gateway is already associated with this route-table!', this);
    }

    const { childToParentDependency, parentToChildDependency } = natGateway.addChild('resourceId', this, 'resourceId');

    // Before adding, updating or deleting route-table's route must add or update nat-gateway.
    childToParentDependency.addBehavior('parent', DiffAction.ADD, 'resourceId', DiffAction.ADD);
    childToParentDependency.addBehavior('parent', DiffAction.ADD, 'resourceId', DiffAction.UPDATE);
    childToParentDependency.addBehavior('parent', DiffAction.DELETE, 'resourceId', DiffAction.ADD);
    childToParentDependency.addBehavior('parent', DiffAction.DELETE, 'resourceId', DiffAction.UPDATE);
    childToParentDependency.addBehavior('parent', DiffAction.UPDATE, 'resourceId', DiffAction.ADD);
    childToParentDependency.addBehavior('parent', DiffAction.UPDATE, 'resourceId', DiffAction.UPDATE);
    // Before deleting nat-gateway must update or delete route-table's route.
    parentToChildDependency.addBehavior('resourceId', DiffAction.DELETE, 'parent', DiffAction.DELETE);
    parentToChildDependency.addBehavior('resourceId', DiffAction.DELETE, 'parent', DiffAction.UPDATE);
  }

  /**
   * @internal
   */
  override async diffProperties(previous: RouteTable): Promise<Diff[]> {
    if (!DiffUtility.isObjectDeepEquals(previous.properties, this.properties, ['associateWithInternetGateway'])) {
      return [
        new Diff(
          this,
          DiffAction.REPLACE,
          'resourceId',
          this.getContext(),
          'route table routes update in place; non-route properties are identity',
        ),
      ];
    }

    return super.diffProperties(previous);
  }

  /**
   * @internal
   */
  override async toHCL(terraform: TerraformModuleScope): Promise<void> {
    const routes: Record<string, unknown>[] = [];

    if (this.properties.associateWithInternetGateway) {
      routes.push({
        cidr_block: '0.0.0.0/0',
        gateway_id: terraform.getRef(this.parents[1], 'InternetGatewayId'),
      });
    }

    // If there are multiple nat-gateways available, route to the first nat-gateway.
    const natGatewayParent = (this.parents as MatchingResource<NatGatewaySchema>[])
      .slice(3)
      .find((p) => hasNodeName(p.getActual(), 'nat-gateway'));
    if (natGatewayParent) {
      routes.push({
        cidr_block: '0.0.0.0/0',
        nat_gateway_id: terraform.getRef(natGatewayParent, 'NatGatewayId'),
      });
    }

    const routeTableSpec: Record<string, unknown> = {
      vpc_id: terraform.getRef(this.parents[0], 'VpcId'),
    };
    if (routes.length > 0) {
      routeTableSpec['route'] = routes;
    }

    const routeTableOctoResource = terraform.addOctoTerraformResource(this as RouteTable, {
      provider: { accountId: this.properties.awsAccountId, regionId: this.properties.awsRegionId },
    });

    const routeTableTFResource = routeTableOctoResource.addTerraformResource(
      'aws_route_table',
      this.resourceId,
      routeTableSpec,
    );
    const routeTableAssocTFResource = routeTableOctoResource.addTerraformResource(
      'aws_route_table_association',
      `${this.resourceId}_assoc`,
      {
        route_table_id: terraform.raw(`${routeTableTFResource.address}.id`),
        subnet_id: terraform.getRef(this.parents[2], 'SubnetId'),
      },
    );
    routeTableOctoResource.output({
      RouteTableId: terraform.raw(`${routeTableTFResource.address}.id`),
      subnetAssociationId: terraform.raw(`${routeTableAssocTFResource.address}.id`),
    });

    if (Object.keys(this.tags).length > 0) {
      routeTableTFResource.attribute('tags', this.tags);
    }
  }

  /**
   * @internal
   */
  private updateNatGatewayResourceDependencyBehaviors(
    natGatewayParent: ReturnType<MatchingResource<NatGatewaySchema>['getActual']>,
  ): void {
    const routeTableToNatGatewayDep = this.getDependency(natGatewayParent, DependencyRelationship.CHILD)!;
    const natGatewayToRouteTableDep = natGatewayParent.getDependency(this, DependencyRelationship.PARENT)!;

    // Before adding, updating or deleting route-table's route must add or update nat-gateway.
    routeTableToNatGatewayDep.addBehavior('parent', DiffAction.ADD, 'resourceId', DiffAction.ADD);
    routeTableToNatGatewayDep.addBehavior('parent', DiffAction.ADD, 'resourceId', DiffAction.UPDATE);
    routeTableToNatGatewayDep.addBehavior('parent', DiffAction.DELETE, 'resourceId', DiffAction.ADD);
    routeTableToNatGatewayDep.addBehavior('parent', DiffAction.DELETE, 'resourceId', DiffAction.UPDATE);
    routeTableToNatGatewayDep.addBehavior('parent', DiffAction.UPDATE, 'resourceId', DiffAction.ADD);
    routeTableToNatGatewayDep.addBehavior('parent', DiffAction.UPDATE, 'resourceId', DiffAction.UPDATE);

    // Before deleting nat-gateway must update or delete route-table's route.
    natGatewayToRouteTableDep.addBehavior('resourceId', DiffAction.DELETE, 'parent', DiffAction.DELETE);
    natGatewayToRouteTableDep.addBehavior('resourceId', DiffAction.DELETE, 'parent', DiffAction.UPDATE);
  }
}
