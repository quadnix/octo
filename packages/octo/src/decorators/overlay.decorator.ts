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
 * @param overlayName - A string that uniquely represents the name of the overlay.
 * @param schema - The schema of the overlay.
 * @param options - Optional settings of the overlay.
 *   - options.createsNothing - The overlay creates no resources, as one only other nodes read from does, so
 *   it declares no action: every diff of it is applied by one that does nothing.
 *
 * @returns The decorated class.
 *
 * @see Definition of [Overlays](/docs/fundamentals/overlays).
 */
export function Overlay<T extends UnknownOverlay>(
  packageName: string,
  overlayName: string,
  schema: Constructable<OverlaySchema<T>>,
  { createsNothing = false }: { createsNothing?: boolean } = {},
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
