import { DependencyRelationship, DiffAction, MatchingResource } from '@quadnix/octo';
import { AlbTargetGroup } from '../alb-target-group/alb-target-group.resource.js';
import type { AlbTargetGroupSchema } from '../alb-target-group/index.schema.js';
import { CloudWatchLogGroup } from '../cloudwatch-log-group/cloudwatch-log-group.resource.js';
import { EcsCluster } from '../ecs-cluster/ecs-cluster.resource.js';
import type { EcsClusterSchema } from '../ecs-cluster/index.schema.js';
import { EcsTaskDefinition } from '../ecs-task-definition/ecs-task-definition.resource.js';
import type { EcsTaskDefinitionSchema } from '../ecs-task-definition/index.schema.js';
import { IamRole } from '../iam-role/iam-role.resource.js';
import type { SecurityGroupSchema } from '../security-group/index.schema.js';
import { SecurityGroup } from '../security-group/security-group.resource.js';
import type { SubnetSchema } from '../subnet/index.schema.js';
import { Subnet } from '../subnet/subnet.resource.js';
import type { VpcSchema } from '../vpc/index.schema.js';
import { Vpc } from '../vpc/vpc.resource.js';
import { EcsService } from './ecs-service.resource.js';
import type { EcsServiceSchema } from './index.schema.js';

const ACCOUNT = { awsAccountId: '123456789012', awsRegionId: 'us-east-1' };

function createParents(): {
  albTargetGroup: AlbTargetGroup;
  cluster: MatchingResource<EcsClusterSchema>;
  securityGroup: SecurityGroup;
  subnet: MatchingResource<SubnetSchema>;
  taskDefinition: EcsTaskDefinition;
} {
  const vpc = new MatchingResource<VpcSchema>(
    new Vpc('vpc-region', { ...ACCOUNT, CidrBlock: '10.0.0.0/16' } as unknown as VpcSchema['properties']),
  );
  const cluster = new MatchingResource<EcsClusterSchema>(
    new EcsCluster('ecs-cluster-qa', { ...ACCOUNT, clusterName: 'qa' } as EcsClusterSchema['properties']),
  );
  const subnet = new MatchingResource<SubnetSchema>(
    new Subnet('subnet-public', { ...ACCOUNT, subnetName: 'public' } as unknown as SubnetSchema['properties'], [vpc]),
  );
  const iamRole = new IamRole('iam-role-ServerRole-backend', {
    awsAccountId: '123456789012',
    policies: [{ policy: 'ecs-tasks.amazonaws.com', policyId: 'assume-role', policyType: 'assume-role-policy' }],
    rolename: 'ServerRole-backend',
  });
  const logGroup = new CloudWatchLogGroup('cloudwatch-log-group-backend', {
    ...ACCOUNT,
    logGroupName: '/ecs/backend',
    retentionInDays: 30,
  });
  const taskDefinition = new EcsTaskDefinition(
    'ecs-task-definition-backend',
    {
      ...ACCOUNT,
      architecture: 'x86_64',
      cpu: 256,
      deploymentTag: '0.0.1',
      environmentVariables: [],
      family: 'qa-public-backend',
      images: [
        {
          command: [],
          essential: true,
          name: 'backend',
          ports: [{ containerPort: 80, protocol: 'tcp' }],
          uri: 'nginx:latest',
        },
      ],
      memory: 512,
    } as unknown as EcsTaskDefinitionSchema['properties'],
    [new MatchingResource(iamRole), new MatchingResource(logGroup)],
  );
  const albTargetGroup = new AlbTargetGroup(
    'alb-target-group-backend',
    { ...ACCOUNT, Name: 'backend', Port: 80 } as unknown as AlbTargetGroupSchema['properties'],
    [vpc],
  );
  const securityGroup = new SecurityGroup(
    'sec-grp-backend',
    { ...ACCOUNT, rules: [] } as unknown as SecurityGroupSchema['properties'],
    [vpc],
  );
  return { albTargetGroup, cluster, securityGroup, subnet, taskDefinition };
}

function createEcsService(
  { cluster, subnet, taskDefinition }: ReturnType<typeof createParents>,
  extraParents: (MatchingResource<AlbTargetGroupSchema> | MatchingResource<SecurityGroupSchema>)[],
): EcsService {
  return new EcsService(
    'ecs-service-backend',
    {
      ...ACCOUNT,
      assignPublicIp: 'ENABLED',
      clusterName: 'qa',
      desiredCount: 1,
      loadBalancers: [],
      serviceName: 'backend',
    } as unknown as EcsServiceSchema['properties'],
    [cluster, new MatchingResource<EcsTaskDefinitionSchema>(taskDefinition), subnet, ...extraParents],
  );
}

describe('EcsService UT', () => {
  describe('constructor()', () => {
    it('should order itself against its task definition, target groups and security groups', () => {
      const parents = createParents();
      const ecsService = createEcsService(parents, [
        new MatchingResource<AlbTargetGroupSchema>(parents.albTargetGroup),
        new MatchingResource<SecurityGroupSchema>(parents.securityGroup),
      ]);

      // The task definition exists, with its latest settings, before the service runs it.
      const serviceToTaskDefinition = ecsService.getDependency(parents.taskDefinition, DependencyRelationship.CHILD)!;
      expect(
        serviceToTaskDefinition.hasMatchingBehavior('properties', DiffAction.UPDATE, 'resourceId', DiffAction.ADD),
      ).toBe(true);
      expect(
        serviceToTaskDefinition.hasMatchingBehavior('properties', DiffAction.UPDATE, 'resourceId', DiffAction.UPDATE),
      ).toBe(true);

      // Each target group and security group exists before the service names it, and is deleted after.
      for (const parent of [parents.albTargetGroup, parents.securityGroup]) {
        const serviceToParent = ecsService.getDependency(parent, DependencyRelationship.CHILD)!;
        const parentToService = parent.getDependency(ecsService, DependencyRelationship.PARENT)!;
        expect(serviceToParent.hasMatchingBehavior('properties', DiffAction.UPDATE, 'resourceId', DiffAction.ADD)).toBe(
          true,
        );
        expect(
          parentToService.hasMatchingBehavior('resourceId', DiffAction.DELETE, 'properties', DiffAction.UPDATE),
        ).toBe(true);
      }
    });
  });

  describe('addAlbTargetGroup()', () => {
    it('should throw when the container does not expose the target group port', () => {
      const parents = createParents();
      const ecsService = createEcsService(parents, []);

      expect(() =>
        ecsService.addAlbTargetGroup(new MatchingResource<AlbTargetGroupSchema>(parents.albTargetGroup), 'sidecar'),
      ).toThrow('Container "sidecar" on port "80" is not exposed by this service!');
    });

    it('should order itself against the target group it is given', () => {
      const parents = createParents();
      const ecsService = createEcsService(parents, []);

      ecsService.addAlbTargetGroup(new MatchingResource<AlbTargetGroupSchema>(parents.albTargetGroup), 'backend');

      const serviceToTargetGroup = ecsService.getDependency(parents.albTargetGroup, DependencyRelationship.CHILD)!;
      const targetGroupToService = parents.albTargetGroup.getDependency(ecsService, DependencyRelationship.PARENT)!;
      expect(
        serviceToTargetGroup.hasMatchingBehavior('properties', DiffAction.UPDATE, 'resourceId', DiffAction.ADD),
      ).toBe(true);
      expect(
        targetGroupToService.hasMatchingBehavior('resourceId', DiffAction.DELETE, 'properties', DiffAction.UPDATE),
      ).toBe(true);
    });
  });
});
