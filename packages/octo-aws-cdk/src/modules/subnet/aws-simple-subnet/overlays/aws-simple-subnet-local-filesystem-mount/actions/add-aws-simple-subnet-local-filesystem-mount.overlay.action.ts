import {
  Action,
  type ActionOutputs,
  type Diff,
  DiffAction,
  type EnhancedModuleSchema,
  Factory,
  type IModelAction,
  MatchingResource,
  OverlayActionExceptionTransactionError,
  hasNodeName,
} from '@quadnix/octo';
import { EfsSchema } from '../../../../../../resources/efs/index.schema.js';
import { EfsMountTarget } from '../../../../../../resources/efs-mount-target/index.js';
import { SecurityGroup } from '../../../../../../resources/security-group/index.js';
import type { Subnet } from '../../../../../../resources/subnet/index.js';
import { SubnetSchema } from '../../../../../../resources/subnet/index.schema.js';
import { VpcSchema } from '../../../../../../resources/vpc/index.schema.js';
import type { AwsSimpleSubnetModule } from '../../../aws-simple-subnet.module.js';
import { AwsSimpleSubnetLocalFilesystemMountOverlay } from '../aws-simple-subnet-local-filesystem-mount.overlay.js';

/**
 * @internal
 */
@Action(AwsSimpleSubnetLocalFilesystemMountOverlay)
export class AddAwsSimpleSubnetLocalFilesystemMountOverlayAction implements IModelAction<AwsSimpleSubnetModule> {
  /**
   * @internal
   */
  filter(diff: Diff): boolean {
    return (
      diff.action === DiffAction.ADD &&
      diff.node instanceof AwsSimpleSubnetLocalFilesystemMountOverlay &&
      hasNodeName(diff.node, 'aws-simple-subnet-local-filesystem-mount-overlay') &&
      diff.field === 'overlayId'
    );
  }

  /**
   * @internal
   */
  async handle(
    diff: Diff<AwsSimpleSubnetLocalFilesystemMountOverlay>,
    actionInputs: EnhancedModuleSchema<AwsSimpleSubnetModule>,
    actionOutputs: ActionOutputs,
  ): Promise<ActionOutputs> {
    const subnetLocalFilesystemMountOverlay = diff.node;
    const properties = subnetLocalFilesystemMountOverlay.properties;

    const { awsAccountId, awsRegionId } = actionInputs.metadata;

    // Get the filesystem through the anchor this overlay joins, and the VPC from the subnet's region.
    const [matchingEfsAnchor, matchingSubnetAnchor] = subnetLocalFilesystemMountOverlay.anchors;
    const [matchingEfsResource] = await matchingEfsAnchor
      .getActual()
      .getParent()
      .getResourcesMatchingSchema(EfsSchema, [], [], { searchBoundaryMembers: false });
    if (!matchingEfsResource) {
      throw new OverlayActionExceptionTransactionError(
        `EFS "${properties.filesystemName}" not found!`,
        diff,
        this.constructor.name,
      );
    }
    const [matchingSubnetResource] = await matchingSubnetAnchor
      .getParent()
      .getResourcesMatchingSchema(SubnetSchema, [], [], { searchBoundaryMembers: false });
    const subnet = matchingSubnetResource.getActual() as Subnet;
    const [matchingVpcResource] = await actionInputs.inputs.region.getResourcesMatchingSchema(VpcSchema, [], [], {
      searchBoundaryMembers: false,
    });

    // Create EFS Mount Target Security Groups.
    const efsMountTargetSG = new SecurityGroup(
      {
        awsAccountId,
        awsRegionId,
        rules: [
          {
            CidrBlock: actionInputs.inputs.subnetCidrBlock,
            Egress: false,
            FromPort: 2049,
            IpProtocol: 'tcp',
            ToPort: 2049,
          },
        ],
      },
      [matchingVpcResource],
    );

    // Create EFS Mount Target.
    const efsMountTarget = new EfsMountTarget({ awsAccountId, awsRegionId }, [
      matchingEfsResource,
      new MatchingResource(subnet),
      new MatchingResource(efsMountTargetSG),
    ]);

    actionOutputs[efsMountTargetSG.resourceId] = efsMountTargetSG;

    actionOutputs[efsMountTarget.resourceId] = efsMountTarget;

    return actionOutputs;
  }
}

/**
 * @internal
 */
@Factory<AddAwsSimpleSubnetLocalFilesystemMountOverlayAction>(AddAwsSimpleSubnetLocalFilesystemMountOverlayAction)
export class AddAwsSimpleSubnetLocalFilesystemMountOverlayActionFactory {
  private static instance: AddAwsSimpleSubnetLocalFilesystemMountOverlayAction;

  /**
   * @internal
   */
  static async create(): Promise<AddAwsSimpleSubnetLocalFilesystemMountOverlayAction> {
    if (!this.instance) {
      this.instance = new AddAwsSimpleSubnetLocalFilesystemMountOverlayAction();
    }
    return this.instance;
  }
}
