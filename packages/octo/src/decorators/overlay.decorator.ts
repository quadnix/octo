import { type Constructable, NodeType, type OverlaySchema, type UnknownOverlay } from '../app.type.js';
import { DecoratorInputError, DecoratorTargetError } from '../errors/index.js';
import { Container } from '../functions/container/container.js';
import { AOverlay } from '../overlays/overlay.abstract.js';
import { ModelSerializationService } from '../services/serialization/model/model-serialization.service.js';
import { ValidationUtility } from '../utilities/validation/validation.utility.js';

/**
 * An `@Overlay` is a class decorator and must be placed on top of a class representing an overlay.
 * - An overlay must also extend the {@link AOverlay} class.
 * - For type safety, the type of overlay being decorated is passed to the decorator.
 *
 * @example
 * ```ts
 * @Overlay<MyOverlay>('@example', 'my-name', MyOverlaySchema)
 * export class MyOverlay extends AOverlay<MyOverlaySchema, MyOverlay> { ... }
 * ```
 *
 * @group Decorators
 *
 * @param packageName - The name of the package under which the overlay is registered.
 * Selecting a unique package name helps avoid collisions between same overlay class names across different libraries.
 * You will reuse the same package name throughout your library for different Octo components you create.
 * @param overlayName - The overlay's name, unique in its package.
 * @param schema - The schema of the overlay.
 * @param options - Optional settings of the overlay.
 *   - options.createsNothing - The overlay creates no resources; other nodes only read from it. It declares
 *   no action, and each of its diffs is applied by one that does nothing.
 *   - options.distinguishedBy - The properties, each holding a plain value, that tell apart the overlays
 *   of this class joining the same models. Octo builds the `overlayId` from the class, the models of the
 *   anchors it is constructed with, and these. Never name a value built from a model's name: join that
 *   model instead.
 *
 * @returns The decorated class.
 *
 * @see Definition of [Overlays](/docs/fundamentals/overlays).
 */
export function Overlay<T extends UnknownOverlay>(
  packageName: string,
  overlayName: string,
  schema: Constructable<OverlaySchema<T>>,
  {
    createsNothing = false,
    distinguishedBy = [],
  }: { createsNothing?: boolean; distinguishedBy?: (keyof OverlaySchema<T>['properties'] & string)[] } = {},
): (constructor: Constructable<T>) => void {
  const container = Container.getInstance();

  return function (constructor: Constructable<T>) {
    if (!ValidationUtility.validatePackageName(packageName)) {
      throw new DecoratorInputError('Invalid package name!', constructor.name, packageName);
    }
    if (!ValidationUtility.validateNodeName(overlayName)) {
      throw new DecoratorInputError('Invalid overlay name!', constructor.name, overlayName);
    }
    if (!(constructor.prototype instanceof AOverlay)) {
      throw new DecoratorTargetError('Class must extend AOverlay!', constructor.name);
    }

    Object.assign(constructor, {
      CREATES_NOTHING: createsNothing,
      IDENTITY: { distinguishedBy: [...distinguishedBy] },
      NODE_NAME: overlayName,
      NODE_PACKAGE: packageName,
      NODE_SCHEMA: schema,
      NODE_TYPE: NodeType.OVERLAY,
    } satisfies Partial<typeof AOverlay>);

    const promise = container.get(ModelSerializationService).then((modelSerializationService) => {
      modelSerializationService.registerClass(`${packageName}/${constructor.name}`, constructor);
    });
    container.registerStartupUnhandledPromise(promise);
  };
}
