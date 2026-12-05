import { AOverlay, type Diff, Overlay } from '@quadnix/octo';
import { AwsEcsAlbAnchor } from '../../../../../anchors/aws-ecs/aws-ecs-alb.anchor.js';
import { AwsEcsAlbServiceOverlaySchema } from './aws-ecs-alb-service.schema.js';

/**
 * @internal
 */
@Overlay('@octo', 'aws-ecs-alb-service-overlay', AwsEcsAlbServiceOverlaySchema)
export class AwsEcsAlbServiceOverlay extends AOverlay<AwsEcsAlbServiceOverlaySchema, AwsEcsAlbServiceOverlay> {
  declare properties: AwsEcsAlbServiceOverlaySchema['properties'];

  /**
   * @param properties The properties of the overlay.
   * @param anchors The anchor this overlay is. The ECS services it serves join it with `addAnchor`.
   *
   * @internal
   */
  constructor(properties: AwsEcsAlbServiceOverlaySchema['properties'], anchors: [AwsEcsAlbAnchor]) {
    super(properties, anchors);
  }

  /**
   * @internal
   */
  override async diffAnchors(): Promise<Diff[]> {
    return [];
  }
}
