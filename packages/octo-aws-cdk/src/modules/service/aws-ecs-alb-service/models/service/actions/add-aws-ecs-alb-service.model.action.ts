import {
  Action,
  type ActionOutputs,
  type Diff,
  DiffAction,
  type EnhancedModuleSchema,
  Factory,
  type IModelAction,
  MatchingResource,
  ModelActionExceptionTransactionError,
  hasNodeName,
} from '@quadnix/octo';
import { Alb } from '../../../../../../resources/alb/index.js';
import { InternetGatewaySchema } from '../../../../../../resources/internet-gateway/index.schema.js';
import { SecurityGroup } from '../../../../../../resources/security-group/index.js';
import { SubnetSchema } from '../../../../../../resources/subnet/index.schema.js';
import { VpcSchema } from '../../../../../../resources/vpc/index.schema.js';
import type { AwsEcsAlbServiceModule } from '../../../aws-ecs-alb-service.module.js';
import { AwsEcsAlbService } from '../aws-ecs-alb-service.model.js';

/**
 * @internal
 */
@Action(AwsEcsAlbService)
export class AddAwsEcsAlbServiceModelAction implements IModelAction<AwsEcsAlbServiceModule> {
  /**
   * @internal
   */
  filter(diff: Diff): boolean {
    return (
      diff.action === DiffAction.ADD &&
      diff.node instanceof AwsEcsAlbService &&
      hasNodeName(diff.node, 'service') &&
      diff.field === 'serviceId'
    );
  }

  /**
   * @internal
   */
  async handle(
    diff: Diff,
    actionInputs: EnhancedModuleSchema<AwsEcsAlbServiceModule>,
    actionOutputs: ActionOutputs,
  ): Promise<ActionOutputs> {
    const { awsAccountId, awsAvailabilityZones, awsRegionId } = actionInputs.metadata;

    const [matchingVpcResource] = await actionInputs.inputs.region.getResourcesMatchingSchema(
      VpcSchema,
      [
        { key: 'awsAccountId', value: awsAccountId },
        { key: 'awsRegionId', value: awsRegionId },
      ],
      [],
      { searchBoundaryMembers: false },
    );

    const [matchingInternetGatewayResource] = await actionInputs.inputs.region.getResourcesMatchingSchema(
      InternetGatewaySchema,
      [
        { key: 'awsAccountId', value: awsAccountId },
        { key: 'awsRegionId', value: awsRegionId },
      ],
      [],
      { searchBoundaryMembers: false },
    );

    const matchingSubnetResources: MatchingResource<SubnetSchema>[] = [];
    for (const subnet of actionInputs.inputs.subnets) {
      const [matchingSubnetResource] = await subnet.getResourcesMatchingSchema(
        SubnetSchema,
        [
          { key: 'awsAccountId', value: awsAccountId },
          { key: 'awsRegionId', value: awsRegionId },
          { key: 'subnetName', value: subnet.subnetName },
        ],
        [],
        { searchBoundaryMembers: false },
      );

      // Validate subnet availability zone.
      if (!awsAvailabilityZones.includes(matchingSubnetResource.getSchemaInstance().properties.AvailabilityZone)) {
        throw new ModelActionExceptionTransactionError(
          'Invalid subnet availability zone!',
          diff,
          this.constructor.name,
        );
      }

      matchingSubnetResources.push(matchingSubnetResource);
    }

    // Create ALB security group.
    const albSG = new SecurityGroup(
      `sec-grp-${actionInputs.inputs.albName}`,
      {
        awsAccountId,
        awsRegionId,
        rules: [
          ...[...new Set(actionInputs.inputs.listeners.map((listener) => listener.Port))].map((port) => ({
            CidrBlock: '0.0.0.0/0',
            Egress: false,
            FromPort: port,
            IpProtocol: 'tcp' as const,
            ToPort: port,
          })),
          {
            CidrBlock: '0.0.0.0/0',
            Egress: true,
            FromPort: 0,
            IpProtocol: 'tcp',
            ToPort: 65535,
          },
        ],
      },
      [matchingVpcResource],
    );

    // Create ALB.
    const alb = new Alb(
      `alb-${actionInputs.inputs.albName}`,
      {
        awsAccountId,
        awsRegionId,
        IpAddressType: 'ipv4',
        Name: actionInputs.inputs.albName,
        Scheme: 'internet-facing',
        Type: 'application',
      },
      [matchingInternetGatewayResource, new MatchingResource(albSG), ...matchingSubnetResources],
    );

    actionOutputs[albSG.resourceId] = albSG;

    actionOutputs[alb.resourceId] = alb;

    return actionOutputs;
  }
}

/**
 * @internal
 */
@Factory<AddAwsEcsAlbServiceModelAction>(AddAwsEcsAlbServiceModelAction)
export class AddAwsEcsAlbServiceModelActionFactory {
  private static instance: AddAwsEcsAlbServiceModelAction;

  /**
   * @internal
   */
  static async create(): Promise<AddAwsEcsAlbServiceModelAction> {
    if (!this.instance) {
      this.instance = new AddAwsEcsAlbServiceModelAction();
    }
    return this.instance;
  }
}
