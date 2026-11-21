import type { Constructable, UnknownAnchor } from '../app.type.js';
import { DecoratorInputError, DecoratorTargetError } from '../errors/index.js';
import { Container } from '../functions/container/container.js';
import { AAnchor } from '../overlays/anchor.abstract.js';
import { ModelSerializationService } from '../services/serialization/model/model-serialization.service.js';
import { ValidationUtility } from '../utilities/validation/validation.utility.js';

/**
 * An `@Anchor` is a class decorator and must be placed on top of a class representing an anchor.
 * - An anchor must also extend the {@link AAnchor} class.
 *
 * @example
 * ```ts
 * @Anchor('@example')
 * export class MyAnchor extends AAnchor<MyAnchorSchema, MyModel> { ... }
 * ```
 *
 * @group Decorators
 *
 * @param packageName - The name of the package under which the anchor is registered.
 * Selecting a unique package name helps avoid collisions between same anchor class names across different libraries.
 * You will reuse the same package name throughout your library for different Octo components you create.
 *
 * @returns The decorated class.
 *
 * @see Definition of [Anchors](/docs/fundamentals/anchors).
 */
export function Anchor(packageName: string): (constructor: Constructable<UnknownAnchor>) => void {
  const container = Container.getInstance();

  return function (constructor: Constructable<UnknownAnchor>) {
    if (!ValidationUtility.validatePackageName(packageName)) {
      throw new DecoratorInputError('Invalid package name!', constructor.name, packageName);
    }
    if (!(constructor.prototype instanceof AAnchor)) {
      throw new DecoratorTargetError('Class must extend AAnchor!', constructor.name);
    }

    Object.assign(constructor, { NODE_PACKAGE: packageName } satisfies Partial<typeof AAnchor>);

    const promise = container.get(ModelSerializationService).then((modelSerializationService) => {
      modelSerializationService.registerClass(`${packageName}/${constructor.name}`, constructor);
    });
    container.registerStartupUnhandledPromise(promise);
  };
}
