import { type Constructable, type ModelName, type ModelSchema, NodeType, type UnknownModel } from '../app.type.js';
import { DecoratorInputError, DecoratorTargetError } from '../errors/index.js';
import { Container } from '../functions/container/container.js';
import { AModel } from '../models/model.abstract.js';
import { AOverlay } from '../overlays/overlay.abstract.js';
import { ModelSerializationService } from '../services/serialization/model/model-serialization.service.js';
import { ValidationUtility } from '../utilities/validation/validation.utility.js';

/**
 * A `@Model` is a class decorator and must be placed on top of a class representing a model.
 * - A model must also extend a base model class.
 * - For type safety, the type of model being decorated is passed to the decorator.
 *
 * @example
 * ```ts
 * @Model<MyModel>('@example', 'region', MyModelSchema)
 * export class MyModel extends Region { ... }
 * ```
 *
 * @group Decorators
 *
 * @param packageName - The name of the package under which the model is registered.
 * Selecting a unique package name helps avoid collisions between same model class names across different libraries.
 * You will reuse the same package name throughout your library for different Octo components you create.
 * @param modelName - The name of the base model you are extending, e.g. `region` for {@link Region}.
 * @param schema - The schema of the model.
 * @param options - Optional settings of the model.
 *   - options.createsNothing - The model creates no resources, as one only other nodes read from does, so
 *   it declares no action: every diff of it is applied by one that does nothing.
 *
 * @returns The decorated class.
 *
 * @see Definition of [Models](/docs/fundamentals/models).
 * @see {@link App}, {@link Region}, and {@link Server} for the base models you can extend.
 */
export function Model<T extends UnknownModel>(
  packageName: string,
  modelName: ModelName,
  schema: Constructable<ModelSchema<T>>,
  { createsNothing = false }: { createsNothing?: boolean } = {},
): (constructor: Constructable<T>) => void {
  const container = Container.getInstance();

  return function (constructor: Constructable<T>) {
    if (!ValidationUtility.validatePackageName(packageName)) {
      throw new DecoratorInputError('Invalid package name!', constructor.name, packageName);
    }
    if (!(constructor.prototype instanceof AModel)) {
      throw new DecoratorTargetError('Class must extend AModel!', constructor.name);
    }
    if (constructor.prototype instanceof AOverlay) {
      throw new DecoratorTargetError('An overlay takes @Overlay, not @Model!', constructor.name);
    }

    Object.assign(constructor, {
      CREATES_NOTHING: createsNothing,
      NODE_NAME: modelName,
      NODE_PACKAGE: packageName,
      NODE_SCHEMA: schema,
      NODE_TYPE: NodeType.MODEL,
    } satisfies Partial<typeof AModel>);

    const promise = container.get(ModelSerializationService).then((modelSerializationService) => {
      modelSerializationService.registerClass(`${packageName}/${constructor.name}`, constructor);
    });
    container.registerStartupUnhandledPromise(promise);
  };
}
