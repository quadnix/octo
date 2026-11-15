import { DependencyRelationship, DiffAction, MatchingResource } from '@quadnix/octo';
import type { InternetGatewaySchema } from '../internet-gateway/index.schema.js';
import { InternetGateway } from '../internet-gateway/internet-gateway.resource.js';
import type { NatGatewaySchema } from '../nat-gateway/index.schema.js';
import { NatGateway } from '../nat-gateway/nat-gateway.resource.js';
import type { SubnetSchema } from '../subnet/index.schema.js';
import { Subnet } from '../subnet/subnet.resource.js';
import type { VpcSchema } from '../vpc/index.schema.js';
import { Vpc } from '../vpc/vpc.resource.js';
import type { RouteTableSchema } from './index.schema.js';
import { RouteTable } from './route-table.resource.js';

const ACCOUNT = { awsAccountId: '123456789012', awsRegionId: 'us-east-1' };

function createParents(): {
  internetGateway: MatchingResource<InternetGatewaySchema>;
  natGateway: NatGateway;
  subnet: MatchingResource<SubnetSchema>;
  vpc: MatchingResource<VpcSchema>;
} {
  const vpc = new MatchingResource<VpcSchema>(
    new Vpc('vpc-region', { ...ACCOUNT, CidrBlock: '10.0.0.0/16' } as unknown as VpcSchema['properties']),
  );
  const internetGateway = new MatchingResource<InternetGatewaySchema>(
    new InternetGateway(
      'igw-region',
      { ...ACCOUNT, internetGatewayName: 'default' } as InternetGatewaySchema['properties'],
      [vpc],
    ),
  );
  const subnet = new MatchingResource<SubnetSchema>(
    new Subnet('subnet-private', { ...ACCOUNT, subnetName: 'private' } as unknown as SubnetSchema['properties'], [vpc]),
  );
  const natGateway = new NatGateway(
    'nat-gateway-public',
    { ...ACCOUNT, ConnectivityType: 'public' } as NatGatewaySchema['properties'],
    [internetGateway, subnet],
  );
  return { internetGateway, natGateway, subnet, vpc };
}

function expectNatGatewayOrdering(routeTable: RouteTable, natGateway: NatGateway): void {
  const routeTableToNatGateway = routeTable.getDependency(natGateway, DependencyRelationship.CHILD)!;
  const natGatewayToRouteTable = natGateway.getDependency(routeTable, DependencyRelationship.PARENT)!;

  // The NAT gateway exists, with its latest settings, before the route through it changes.
  for (const action of [DiffAction.ADD, DiffAction.DELETE, DiffAction.UPDATE]) {
    expect(routeTableToNatGateway.hasMatchingBehavior('parent', action, 'resourceId', DiffAction.ADD)).toBe(true);
    expect(routeTableToNatGateway.hasMatchingBehavior('parent', action, 'resourceId', DiffAction.UPDATE)).toBe(true);
  }

  // The route through the NAT gateway goes before the NAT gateway does.
  expect(natGatewayToRouteTable.hasMatchingBehavior('resourceId', DiffAction.DELETE, 'parent', DiffAction.DELETE)).toBe(
    true,
  );
  expect(natGatewayToRouteTable.hasMatchingBehavior('resourceId', DiffAction.DELETE, 'parent', DiffAction.UPDATE)).toBe(
    true,
  );
}

describe('RouteTable UT', () => {
  describe('constructor()', () => {
    it('should order itself against the NAT gateway it routes through', () => {
      const { internetGateway, natGateway, subnet, vpc } = createParents();
      const routeTable = new RouteTable(
        'rt-private',
        { ...ACCOUNT, associateWithInternetGateway: false } as RouteTableSchema['properties'],
        [vpc, internetGateway, subnet, new MatchingResource<NatGatewaySchema>(natGateway)],
      );

      expectNatGatewayOrdering(routeTable, natGateway);
    });
  });

  describe('addRouteToNatGateway()', () => {
    it('should throw when a NAT gateway is already associated', () => {
      const { internetGateway, natGateway, subnet, vpc } = createParents();
      const routeTable = new RouteTable(
        'rt-private',
        { ...ACCOUNT, associateWithInternetGateway: false } as RouteTableSchema['properties'],
        [vpc, internetGateway, subnet, new MatchingResource<NatGatewaySchema>(natGateway)],
      );

      expect(() => routeTable.addRouteToNatGateway(new MatchingResource<NatGatewaySchema>(natGateway))).toThrow(
        'A NAT Gateway is already associated with this route-table!',
      );
    });

    it('should order itself against the NAT gateway it is given', () => {
      const { internetGateway, natGateway, subnet, vpc } = createParents();
      const routeTable = new RouteTable(
        'rt-private',
        { ...ACCOUNT, associateWithInternetGateway: false } as RouteTableSchema['properties'],
        [vpc, internetGateway, subnet],
      );

      routeTable.addRouteToNatGateway(new MatchingResource<NatGatewaySchema>(natGateway));

      expectNatGatewayOrdering(routeTable, natGateway);
    });
  });
});
