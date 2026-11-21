import type { Constructable, ModuleSchema, UnknownModule } from '../app.type.js';
import { DecoratorInputError, DecoratorTargetError } from '../errors/index.js';
import { Container } from '../functions/container/container.js';
import { AModule } from '../modules/module.abstract.js';
import { ModuleContainer } from '../modules/module.container.js';
import { ValidationUtility } from '../utilities/validation/validation.utility.js';

/**
 * A `@Module` is a class decorator and must be placed on top of a class representing a module.
 * - A module must also extend the {@link AModule} class.
 * - For type safety, the type of module being decorated is passed to the decorator.
 *
 * Decorating a class registers it with Octo, which is what makes the module loadable by name
 * with {@link Octo.loadModule}.
 *
 * @example
 * ```ts
 * @Module<MyModule>('@example', MyModuleSchema)
 * export class MyModule extends AModule<MyModuleSchema, MyRegion> { ... }
 * ```
 *
 * @group Decorators
 *
 * @param packageName - The name of the package under which the module is registered.
 * Selecting a unique package name helps avoid collisions between same module class names across different libraries.
 * You will reuse the same package name throughout your library for different Octo components you create.
 * @param schema - The schema of the module, describing the inputs it accepts.
 *
 * @returns The decorated class.
 *
 * @see Definition of [Modules](/docs/fundamentals/modules).
 */
export function Module<T extends UnknownModule>(
  packageName: string,
  schema: Constructable<ModuleSchema<T>>,
): (constructor: Constructable<T>) => void {
  const container = Container.getInstance();

  return function (constructor: Constructable<T>) {
    if (!ValidationUtility.validatePackageName(packageName)) {
      throw new DecoratorInputError('Invalid package name!', constructor.name, packageName);
    }
    if (!(constructor.prototype instanceof AModule)) {
      throw new DecoratorTargetError('Class must extend AModule!', constructor.name);
    }

    Object.assign(constructor, {
      MODULE_PACKAGE: packageName,
      MODULE_SCHEMA: schema,
    } satisfies Partial<typeof AModule>);

    const promise = container.get(ModuleContainer).then((moduleContainer) => {
      moduleContainer.register(constructor, { packageName });
    });
    container.registerStartupUnhandledPromise(promise);
  };
}
