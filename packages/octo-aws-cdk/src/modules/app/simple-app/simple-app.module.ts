import { AModule, App, Module } from '@quadnix/octo';
import { SimpleAppModuleSchema } from './index.schema.js';

/**
 * `SimpleAppModule` names the app (`name`), the root node every other module hangs from; it creates no resources.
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
 * @limit One app per definition file; everything else in the graph hangs from it.
 *
 * @losesData Nothing of its own. Renaming the app replaces what has no provider-unique name, EFS among it, and that
 * loses its files.
 *
 * @replaces Changing `name` gives every node a new id. A resource with a provider-unique name, such as a bucket, a
 * table or a function, moves; the rest are deleted and created again: VPCs, subnets, internet and NAT gateways, route
 * tables, network ACLs, security groups, EFS and its mount targets, ALB listeners, CloudFront invalidations and
 * DynamoDB replicas.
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
