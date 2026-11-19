import { ATerraformResource, Diff, DiffAction, DiffUtility, Resource, type TerraformModuleScope } from '@quadnix/octo';
import { EcrImageSchema } from './index.schema.js';

/**
 * @internal
 */
@Resource<EcrImage>('@octo', 'ecr-image', EcrImageSchema, {
  destroyLosesData: ['aws_ecr_repository'],
  uniqueProperties: [{ path: 'imageId', within: ['awsAccountId', 'awsRegionId'] }],
})
export class EcrImage extends ATerraformResource<EcrImageSchema, EcrImage> {
  declare properties: EcrImageSchema['properties'];
  declare response: EcrImageSchema['response'];

  /**
   * @internal
   */
  constructor(resourceId: string, properties: EcrImageSchema['properties']) {
    super(resourceId, properties, []);
  }

  /**
   * @internal
   */
  override async diffProperties(previous: EcrImage): Promise<Diff[]> {
    if (!DiffUtility.isObjectDeepEquals(previous.properties, this.properties, ['imageTagsToKeep'])) {
      return [
        new Diff(
          this,
          DiffAction.REPLACE,
          'resourceId',
          this.getContext(),
          'name is force-new on aws_ecr_repository; a change recreates it',
        ),
      ];
    }

    return super.diffProperties(previous);
  }

  /**
   * @internal
   */
  override async toHCL(terraform: TerraformModuleScope): Promise<void> {
    const ecrImageOctoResource = terraform.addOctoTerraformResource(this as EcrImage, {
      provider: { accountId: this.properties.awsAccountId, regionId: this.properties.awsRegionId },
    });

    const ecrImageTFResource = ecrImageOctoResource.addTerraformResource('aws_ecr_repository', this.resourceId, {
      force_delete: true,
      image_scanning_configuration: { scan_on_push: false },
      image_tag_mutability: 'IMMUTABLE',
      name: this.properties.imageId,
    });

    // ECR expires every image past the newest `imageTagsToKeep`.
    ecrImageOctoResource.addTerraformResource('aws_ecr_lifecycle_policy', `${this.resourceId}-lifecycle-policy`, {
      policy: terraform.jsonencode({
        rules: [
          {
            action: { type: 'expire' },
            description: `Keep the ${this.properties.imageTagsToKeep} newest images.`,
            rulePriority: 1,
            selection: {
              countNumber: this.properties.imageTagsToKeep,
              countType: 'imageCountMoreThan',
              tagStatus: 'any',
            },
          },
        ],
      }),
      repository: terraform.raw(`${ecrImageTFResource.address}.name`),
    });

    ecrImageOctoResource.output({
      registryId: terraform.raw(`${ecrImageTFResource.address}.registry_id`),
      repositoryArn: terraform.raw(`${ecrImageTFResource.address}.arn`),
      repositoryName: terraform.raw(`${ecrImageTFResource.address}.name`),
      repositoryUri: terraform.raw(`${ecrImageTFResource.address}.repository_url`),
    });

    if (Object.keys(this.tags).length > 0) {
      ecrImageTFResource.attribute('tags', this.tags);
    }
  }
}
