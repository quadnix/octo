import { AModule, type Account, Module, ModuleError } from '@quadnix/octo';
import { AwsEcrImageAnchorSchema } from '../../../anchors/aws-ecr/aws-ecr-image.anchor.schema.js';
import { AwsEcrImageTagModuleSchema } from './index.schema.js';
import { AwsEcrImageTagOverlay } from './overlays/aws-ecr-image-tag/index.js';

/**
 * `AwsEcrImageTagModule` is an ECR-based AWS module that publishes one version of a container image.
 * It builds the image from a Dockerfile and pushes it into the repositories of the image it points
 * at - terraform has no resource that puts an image into a registry, so octo drives the build and
 * the push itself.
 *
 * A repository holds many versions, so it is pointed at by many of these modules, one per version.
 * Adding a module publishes a version alongside the ones already there; removing a module deletes
 * that version and leaves the rest untouched. A published version is never edited: a tag is
 * immutable, so republishing one deletes it first.
 *
 * @cost ECR storage of the version pushed, about $0.10 per GB-month; the build itself runs on the machine running
 * octo.
 *
 * @downtime None of its own: an execution moves to a new version as its own `downtime` says. Building and pushing
 * the image lengthens the apply by however long Docker takes.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Image, stub } from '@quadnix/octo';
 * import { AwsEcrImageTagModule } from '@quadnix/octo-aws-cdk/modules/image/aws-ecr-image-tag';
 *
 * octo.loadModule(AwsEcrImageTagModule, 'my-image-tag-module', {
 *   architecture: 'arm64',
 *   buildArguments: { NODE_ENV: 'production' },
 *   buildSecrets: { NPM_TOKEN: 'NPM_TOKEN' },
 *   dockerfileDirectory: 'images/nginx',
 *   dockerfileName: 'Dockerfile',
 *   image: stub<Image>('${{my-image-module.model.image}}'),
 *   imageTag: '0.0.1'
 * });
 * ```
 *
 * @group Modules/Image/AwsEcrImageTag
 *
 * @keywords build docker image, push image, publish a version, dockerfile, container build, image tag
 *
 * @limit The machine running octo needs Docker, and the image is built for one `architecture`; the execution
 * running it must run that processor.
 *
 * @limit `buildSecrets` reach the build as Docker secrets and stay out of the image's layers; `buildArguments` are
 * written into the image's history.
 *
 * @losesData Deleting the module deletes that version from every repository, which octo can only build again while
 * `dockerfileDirectory` still holds its code.
 *
 * @reference Resources {@link EcrImageTagSchema}
 *
 * @replaces Changing what the image is built from publishes the tag again: the old version is deleted first, since
 * a tag is immutable.
 *
 * @see {@link AwsEcrImageTagModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 */
@Module<AwsEcrImageTagModule>('@octo', AwsEcrImageTagModuleSchema)
export class AwsEcrImageTagModule extends AModule<AwsEcrImageTagModuleSchema, AwsEcrImageTagOverlay> {
  /**
   * Creates the overlay holding this version, joined to the image whose repositories it is
   * published into.
   */
  async onInit(inputs: AwsEcrImageTagModuleSchema): Promise<AwsEcrImageTagOverlay> {
    const image = inputs.image;

    // Get the ECR image this version is published into.
    const [matchingAwsEcrImageAnchor] = await image.getAnchorsMatchingSchema(AwsEcrImageAnchorSchema, [], {
      searchBoundaryMembers: false,
    });
    if (!matchingAwsEcrImageAnchor) {
      throw new ModuleError(`Image "${image.imageId}" is not held in ECR!`, this.constructor.name);
    }

    // Publish a new version of the image. The tag is part of the overlay's id, so another tag is
    // another overlay, and editing this one is the old version leaving and the new one arriving.
    // The id takes no dots, which an image tag routinely has: octo addresses an overlay by a key it
    // splits on dots, and an id carrying one is cut short of itself. An overlay id is unique across
    // the app, and an image only within its account, so the id names the account too.
    const imageTagId = inputs.imageTag.replace(/[^\w-]/g, '-');
    const account = image.getParents()['account'][0].to as Account;

    return new AwsEcrImageTagOverlay(
      `aws-ecr-image-tag-overlay-${account.accountId}-${image.imageId}-${imageTagId}`,
      {
        architecture: inputs.architecture,
        buildArguments: inputs.buildArguments!,
        buildSecrets: inputs.buildSecrets!,
        dockerfileDirectory: inputs.dockerfileDirectory,
        dockerfileName: inputs.dockerfileName!,
        imageId: image.imageId,
        imageTag: inputs.imageTag,
      },
      [matchingAwsEcrImageAnchor],
    );
  }
}
