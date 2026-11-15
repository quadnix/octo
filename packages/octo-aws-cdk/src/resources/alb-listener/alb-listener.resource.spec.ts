import { DependencyRelationship, DiffAction, MatchingResource } from '@quadnix/octo';
import { Alb } from '../alb/alb.resource.js';
import type { AlbSchema } from '../alb/index.schema.js';
import { AlbTargetGroup } from '../alb-target-group/alb-target-group.resource.js';
import type { AlbTargetGroupSchema } from '../alb-target-group/index.schema.js';
import type { InternetGatewaySchema } from '../internet-gateway/index.schema.js';
import { InternetGateway } from '../internet-gateway/internet-gateway.resource.js';
import type { SecurityGroupSchema } from '../security-group/index.schema.js';
import { SecurityGroup } from '../security-group/security-group.resource.js';
import type { VpcSchema } from '../vpc/index.schema.js';
import { Vpc } from '../vpc/vpc.resource.js';
import { AlbListener } from './alb-listener.resource.js';
import type { AlbListenerSchema } from './index.schema.js';

const ACCOUNT = { awsAccountId: '123456789012', awsRegionId: 'us-east-1' };

describe('AlbListener UT', () => {
  describe('constructor()', () => {
    it('should order itself against the target groups it forwards to', () => {
      const vpc = new MatchingResource<VpcSchema>(
        new Vpc('vpc-region', { ...ACCOUNT, CidrBlock: '10.0.0.0/16' } as unknown as VpcSchema['properties']),
      );
      const internetGateway = new InternetGateway(
        'igw-region',
        { ...ACCOUNT, internetGatewayName: 'default' } as InternetGatewaySchema['properties'],
        [vpc],
      );
      const securityGroup = new SecurityGroup(
        'sec-grp-alb',
        { ...ACCOUNT, rules: [] } as unknown as SecurityGroupSchema['properties'],
        [vpc],
      );
      const alb = new Alb('alb-backend', { ...ACCOUNT, Name: 'backend' } as unknown as AlbSchema['properties'], [
        new MatchingResource<InternetGatewaySchema>(internetGateway),
        new MatchingResource<SecurityGroupSchema>(securityGroup),
      ]);
      const albTargetGroup = new AlbTargetGroup(
        'alb-target-group-backend',
        { ...ACCOUNT, Name: 'backend', Port: 80 } as unknown as AlbTargetGroupSchema['properties'],
        [vpc],
      );

      const albListener = new AlbListener(
        'alb-listener-80',
        {
          ...ACCOUNT,
          DefaultActions: [
            {
              action: { TargetGroups: [{ targetGroupName: 'backend', Weight: 100 }] },
              actionType: 'forward',
            },
          ],
          Port: 80,
          Protocol: 'HTTP',
          rules: [],
        } as unknown as AlbListenerSchema['properties'],
        [new MatchingResource<AlbSchema>(alb), new MatchingResource<AlbTargetGroupSchema>(albTargetGroup)],
      );

      const listenerToTargetGroup = albListener.getDependency(albTargetGroup, DependencyRelationship.CHILD)!;
      const targetGroupToListener = albTargetGroup.getDependency(albListener, DependencyRelationship.PARENT)!;

      // The target group exists before the listener forwards to it, and stops being forwarded to before it goes.
      expect(
        listenerToTargetGroup.hasMatchingBehavior('properties', DiffAction.UPDATE, 'resourceId', DiffAction.ADD),
      ).toBe(true);
      expect(
        targetGroupToListener.hasMatchingBehavior('resourceId', DiffAction.DELETE, 'properties', DiffAction.UPDATE),
      ).toBe(true);
    });
  });
});
