import {
  AModule,
  type Account,
  type MatchingAnchor,
  Module,
  ModuleError,
  type Subnet,
  SubnetType,
} from '@quadnix/octo';
import { AwsEcsAlbAnchor } from '../../../anchors/aws-ecs/aws-ecs-alb.anchor.js';
import { AwsEcsServiceAnchorSchema } from '../../../anchors/aws-ecs/aws-ecs-service.anchor.schema.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { AwsEcsAlbServiceModuleSchema } from './index.schema.js';
import { AwsEcsAlbService } from './models/service/index.js';
import { AwsEcsAlbServiceOverlay } from './overlays/aws-ecs-alb-service/index.js';

/**
 * `AwsEcsAlbServiceModule` creates an Application Load Balancer in front of ECS executions, with its `listeners`,
 * routing rules and `targets`.
 *
 * @cost An ALB bills every hour it exists, about $0.0225 an hour in us-east-1 (about $16 a month) whether it
 * serves or not, plus about $0.008 per load balancer capacity unit-hour of traffic. Data sent to the internet is
 * billed on top.
 *
 * @downtime Changing a target group's health check updates it in place. A replaced load balancer gets a new DNS
 * name, so whatever calls it by the old one fails until it moves. A replaced target group drains its targets for
 * up to 300 seconds, AWS's default deregistration delay.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Execution, type Region, type Subnet, stub } from '@quadnix/octo';
 * import { AwsEcsAlbServiceModule } from '@quadnix/octo-aws-cdk/modules/service/aws-ecs-alb-service';
 *
 * octo.loadModule(AwsEcsAlbServiceModule, 'my-alb-module', {
 *   albName: 'my-load-balancer',
 *   listeners: [{
 *     DefaultActions: [{
 *       action: {
 *         TargetGroups: [{ targetGroupName: 'my-target-group', Weight: 100 }],
 *       },
 *       actionType: 'forward',
 *     }],
 *     Port: 80,
 *     rules: [],
 *   }],
 *   region: stub<Region>('${{my-region-module.model.region}}'),
 *   subnets: [
 *     stub<Subnet>('${{my-public-subnet-1-module.model.subnet}}'),
 *     stub<Subnet>('${{my-public-subnet-2-module.model.subnet}}'),
 *   ],
 *   targets: [{
 *     containerName: 'web',
 *     containerPort: 3000,
 *     execution: stub<Execution>('${{my-execution-module.model.execution}}'),
 *     healthCheck: {
 *       HealthCheckIntervalSeconds: 30,
 *       HealthCheckPath: '/health',
 *       HealthCheckPort: 3000,
 *       HealthCheckProtocol: 'HTTP',
 *       HealthCheckTimeoutSeconds: 5,
 *       HealthyThresholdCount: 3,
 *       Matcher: { HttpCode: 200 },
 *       UnhealthyThresholdCount: 3,
 *     },
 *     Name: 'my-target-group',
 *   }]
 * });
 * ```
 *
 * @group Modules/Service/AwsEcsAlbService
 *
 * @limit AWS needs an ALB's subnets in at least two availability zones, so its region comes from
 * `AwsMultiAzRegionModule`.
 *
 * @limit `albName` is at most 32 characters, unique in its region. The load balancer is internet-facing and
 * answers anyone who reaches it, even behind `AwsCloudFrontServiceModule`.
 *
 * @limit Every listener speaks plain HTTP: the load balancer holds no certificate and serves no HTTPS. Users
 * reach it over HTTPS only through `AwsCloudFrontServiceModule` in front of it.
 *
 * @limit The load balancer's security group admits TCP port 80 from anywhere and nothing else inbound, so a listener
 * on another port cannot be reached.
 *
 * @limit Every target group registers tasks by IP and speaks HTTP/1 to them over IPv4; HTTP/2 and gRPC to a task are
 * not available.
 *
 * @losesData Nothing: a load balancer holds no data.
 *
 * @reference Resources {@link AlbListenerSchema}
 * @reference Resources {@link AlbSchema}
 * @reference Resources {@link AlbTargetGroupSchema}
 * @reference Resources {@link EcsServiceSchema}
 * @reference Resources {@link SecurityGroupSchema}
 *
 * @replaces Changing `albName` or `region` replaces the load balancer; its `subnets` change in place.
 * Changing a target's name, port or protocol replaces its target group.
 *
 * @see {@link AwsEcsAlbServiceModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Service](/sdk/octo/class/Service) to learn more about the `Service` model.
 */
@Module<AwsEcsAlbServiceModule>('@octo', AwsEcsAlbServiceModuleSchema)
export class AwsEcsAlbServiceModule extends AModule<AwsEcsAlbServiceModuleSchema, AwsEcsAlbService> {
  /**
   * Validates the subnets are public, creates the load balancer, and overlays it onto the executions it routes to.
   */
  async onInit(inputs: AwsEcsAlbServiceModuleSchema): Promise<[AwsEcsAlbService, AwsEcsAlbServiceOverlay]> {
    const region = inputs.region;
    const { subnets } = await this.registerMetadata(inputs);

    // Validate subnet.
    const associatedPublicSubnets: Subnet[] = [];
    for (const { subnetName } of inputs.subnets || []) {
      const regionSubnet = subnets.find((s) => s.subnetName === subnetName);
      if (!regionSubnet) {
        throw new ModuleError(
          `Subnet "${subnetName}" not found in region "${region.regionId}"!`,
          this.constructor.name,
        );
      }
      if (regionSubnet.subnetType !== SubnetType.PUBLIC) {
        throw new ModuleError(`Subnet "${subnetName}" is not public!`, this.constructor.name);
      }
      associatedPublicSubnets.push(regionSubnet);
    }
    if (associatedPublicSubnets.length < 2) {
      throw new ModuleError('At least two public subnets are required!', this.constructor.name);
    }

    // Create a new ALB.
    const service = new AwsEcsAlbService(inputs.albName, associatedPublicSubnets);

    // Add anchors.
    const ecsAlbAnchor = new AwsEcsAlbAnchor('AwsEcsAlbAnchor', { albName: inputs.albName }, service);
    service.addAnchor(ecsAlbAnchor);

    // Get matching ecs service anchors for each target.
    const matchingEcsServiceAnchors: MatchingAnchor<AwsEcsServiceAnchorSchema>[] = [];
    for (const target of inputs.targets || []) {
      const [matchingEcsServiceAnchor] = await target.execution.getAnchorsMatchingSchema(
        AwsEcsServiceAnchorSchema,
        [],
        {
          searchBoundaryMembers: false,
        },
      );
      matchingEcsServiceAnchors.push(matchingEcsServiceAnchor);
    }

    // Add overlay for alb and ecs execution. An overlay id is unique across the app, and two regions
    // may each hold an ALB of one name, so the id names the region too.
    const ecsAlbServiceOverlay = new AwsEcsAlbServiceOverlay(
      `aws-ecs-alb-service-overlay-${region.regionId}-${inputs.albName}`,
      {},
      [ecsAlbAnchor, ...matchingEcsServiceAnchors],
    );

    return [service, ecsAlbServiceOverlay];
  }

  /**
   * Resolves the account, region, availability zones, and the subnet models this load balancer sits in.
   */
  override async registerMetadata(inputs: AwsEcsAlbServiceModuleSchema): Promise<{
    awsAccountId: string;
    awsAvailabilityZones: string[];
    awsRegionId: string;
    subnets: Subnet[];
  }> {
    const region = inputs.region;
    const account = region.getParents()['account'][0].to as Account;
    const subnets = (region.getChildren('subnet')['subnet'] || []).map((d) => d.to as Subnet);

    // Get AWS Region ID.
    const [matchingAnchor] = await region.getAnchorsMatchingSchema(AwsRegionAnchorSchema, [], {
      searchBoundaryMembers: false,
    });
    const { awsRegionAZs, awsRegionId } = matchingAnchor.getSchemaInstance().properties;

    return {
      awsAccountId: account.accountId,
      awsAvailabilityZones: awsRegionAZs,
      awsRegionId,
      subnets,
    };
  }
}
