import { AModule, Module, ModuleError, StringUtility } from '@quadnix/octo';
import { AwsDeploymentAnchor } from '../../../anchors/aws-deployment/aws-deployment.anchor.js';
import type { AwsDeploymentAnchorSchema } from '../../../anchors/aws-deployment/aws-deployment.anchor.schema.js';
import { AwsEcrImageAnchorSchema } from '../../../anchors/aws-ecr/aws-ecr-image.anchor.schema.js';
import { AwsDeploymentModuleSchema } from './index.schema.js';
import { AwsDeployment } from './models/deployment/index.js';
import { AwsDeploymentImageOverlay } from './overlays/aws-deployment-image/index.js';

/**
 * `AwsDeploymentModule` is an AWS deployment module that provides an implementation for the
 * `Deployment` model. A deployment is one version of a server's code: the container image it is in,
 * and what it needs to run - command, ports, CPU, memory and timeout. It creates nothing
 * and knows nothing about where the code runs. The execution that runs it checks the fields its
 * runtime needs, so a field one runtime ignores can still be set.
 *
 * An image octo publishes is named by its image and tag rather than by its URI, so the image is always
 * pushed before anything runs it. The module publishing the tag, `AwsEcrImageTagModule`, must be loaded
 * too; the execution running the deployment fails if the tag is not published where it runs.
 *
 * @cost Nothing: it creates no resources.
 *
 * @downtime None of its own: a new deployment is rolled out by the execution running it, as that execution's
 * `downtime` says.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Image, type Server, stub } from '@quadnix/octo';
 * import { AwsDeploymentModule } from '@quadnix/octo-aws-cdk/modules/deployment/aws-deployment';
 *
 * octo.loadModule(AwsDeploymentModule, 'my-deployment-module', {
 *   deploymentTag: 'v1',
 *   image: stub<Image>('${{my-image-module.model.image}}'),
 *   imageTag: '0.0.1',
 *   memory: 512,
 *   ports: [{ containerPort: 8080, protocol: 'tcp' }],
 *   server: stub<Server>('${{my-server-module.model.server}}'),
 *   timeoutInSeconds: 30,
 * });
 * ```
 *
 * @group Modules/Deployment/AwsDeployment
 *
 * @keywords release, version of my code, container image, deploy new code, command, ports, cpu and memory
 *
 * @limit An image octo publishes is named by `image` and `imageTag`, and needs its `AwsEcrImageTagModule` loaded;
 * `imageUri` names any other image, which only ECS runs. Lambda needs `memory` of 128 to 10,240 MiB,
 * `timeoutInSeconds` of 1 to 900, and at most one port.
 *
 * @losesData Nothing.
 *
 * @replaces Nothing: it creates no resources. A new `deploymentTag` is a new version the execution rolls onto.
 *
 * @see {@link AwsDeploymentModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Deployment](/sdk/octo/class/Deployment) to learn more about the `Deployment` model.
 */
@Module<AwsDeploymentModule>('@octo', AwsDeploymentModuleSchema)
export class AwsDeploymentModule extends AModule<AwsDeploymentModuleSchema, AwsDeployment> {
  /**
   * Creates the deployment under its server, anchors what it needs, and links it to the ECR image
   * whose tag it runs.
   */
  async onInit(inputs: AwsDeploymentModuleSchema): Promise<(AwsDeployment | AwsDeploymentImageOverlay)[]> {
    const { image, imageTag, imageUri, server } = inputs;

    // Validate the image is named exactly one way.
    if (!!imageUri === !!image || !!image !== !!imageTag) {
      throw new ModuleError(
        'Name the image either by "image" and "imageTag", or by "imageUri"!',
        this.constructor.name,
      );
    }

    // Create a new deployment.
    const deployment = new AwsDeployment(inputs.deploymentTag);
    server.addDeployment(deployment);
    const models: (AwsDeployment | AwsDeploymentImageOverlay)[] = [deployment];

    // Add anchors.
    const deploymentImage: AwsDeploymentAnchorSchema['properties']['image'] = image
      ? { imageId: image.imageId, imageTag: imageTag!, kind: 'ecr' }
      : { kind: 'uri', uri: imageUri! };
    const deploymentAnchor = new AwsDeploymentAnchor(
      'AwsDeploymentAnchor',
      {
        command: inputs.command!,
        cpu: inputs.cpu!,
        image: deploymentImage,
        memory: inputs.memory!,
        ports: inputs.ports!.map((p) => ({ containerPort: p.containerPort, protocol: p.protocol })),
        timeoutInSeconds: inputs.timeoutInSeconds!,
      },
      deployment,
    );
    deployment.addAnchor(deploymentAnchor);

    if (!image) {
      return models;
    }

    // Link the deployment to the image.
    const [matchingAwsEcrImageAnchor] = await image.getAnchorsMatchingSchema(AwsEcrImageAnchorSchema, [], {
      searchBoundaryMembers: false,
    });
    const overlayIdSuffix = StringUtility.deterministicHash([server.serverKey, deployment.deploymentTag]).substring(
      0,
      12,
    );
    models.push(
      new AwsDeploymentImageOverlay(
        `aws-deployment-image-overlay-${overlayIdSuffix}`,
        {
          deploymentTag: deployment.deploymentTag,
          imageId: image.imageId,
          imageTag: imageTag!,
          serverKey: server.serverKey,
        },
        [deploymentAnchor, matchingAwsEcrImageAnchor],
      ),
    );

    return models;
  }
}
