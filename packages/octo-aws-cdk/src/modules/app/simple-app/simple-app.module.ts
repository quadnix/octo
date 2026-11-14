import { AModule, App, Module } from '@quadnix/octo';
import { SimpleAppModuleSchema } from './index.schema.js';

/**
 * `SimpleAppModule` is a simple module to provide an implementation for the `App` model.
 * It creates the root node of your infrastructure's model graph, but does not create any resources.
 *
 * @cost Nothing: it creates no resources.
 *
 * @downtime None: it creates no resources.
 *
 * @example
 * TypeScript
 * ```ts
 * import { SimpleAppModule } from '@quadnix/octo-aws-cdk/modules/app/simple-app';
 *
 * octo.loadModule(SimpleAppModule, 'my-app-module', { name: 'test-app' });
 * ```
 *
 * @group Modules/App/SimpleApp
 *
 * @keywords app, application, root of the graph, app name
 *
 * @limit One app per definition file; everything else in the graph hangs from it.
 *
 * @losesData Nothing of its own. Renaming the app replaces everything in it, and that loses whatever each module's
 * `losesData` names.
 *
 * @replaces Changing `name` gives every node a new id, so every resource of the app is deleted and created again.
 *
 * @see {@link SimpleAppModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [App](/sdk/octo/class/App) to learn more about the `App` model.
 */
@Module<SimpleAppModule>('@octo', SimpleAppModuleSchema)
export class SimpleAppModule extends AModule<SimpleAppModuleSchema, App> {
  /**
   * Creates the root app, which every other module hangs off.
   */
  async onInit(inputs: SimpleAppModuleSchema): Promise<App> {
    return new App(inputs.name);
  }
}
