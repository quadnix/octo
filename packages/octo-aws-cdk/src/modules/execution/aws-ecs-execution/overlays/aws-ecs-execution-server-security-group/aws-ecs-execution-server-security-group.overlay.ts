import { AOverlay, type Diff, type MatchingAnchor, Overlay } from '@quadnix/octo';
import type { AwsSecurityGroupAnchor } from '../../../../../anchors/aws-security-group/aws-security-group.anchor.js';
import type { AwsSecurityGroupAnchorSchema } from '../../../../../anchors/aws-security-group/aws-security-group.anchor.schema.js';
import { AwsEcsExecutionServerSecurityGroupOverlaySchema } from './aws-ecs-execution-server-security-group.schema.js';

/**
 * @internal
 */
@Overlay('@octo', 'aws-ecs-execution-server-security-group-overlay', AwsEcsExecutionServerSecurityGroupOverlaySchema)
export class AwsEcsExecutionServerSecurityGroupOverlay extends AOverlay<
  AwsEcsExecutionServerSecurityGroupOverlaySchema,
  AwsEcsExecutionServerSecurityGroupOverlay
> {
  declare anchors: [
    AwsSecurityGroupAnchor,
    MatchingAnchor<AwsSecurityGroupAnchorSchema>,
    ...MatchingAnchor<AwsSecurityGroupAnchorSchema>[],
  ];
  declare properties: AwsEcsExecutionServerSecurityGroupOverlaySchema['properties'];

  /**
   * @param properties The properties of the overlay.
   * @param anchors The anchor this overlay is. The anchors it joins are added with `addAnchor`, in the
   * order `anchors` declares.
   *
   * @internal
   */
  constructor(
    properties: AwsEcsExecutionServerSecurityGroupOverlaySchema['properties'],
    anchors: [AwsSecurityGroupAnchor],
  ) {
    super(properties, anchors);
  }

  /**
   * @internal
   */
  override async diffAnchors(): Promise<Diff[]> {
    return [];
  }
}
