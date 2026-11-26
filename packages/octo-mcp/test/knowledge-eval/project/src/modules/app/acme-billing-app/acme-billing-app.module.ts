import { AModule, App, Module } from '@quadnix/octo';
import { AcmeBillingAppModuleSchema } from './index.schema.js';

/**
 * `AcmeBillingAppModule` names Acme's billing app (`name`) as the root of the graph and records the `costCenter` its
 * spend is charged to; it creates no resources.
 *
 * @cost Nothing: it creates no resources.
 *
 * @downtime None: it creates no resources.
 *
 * @example
 * ```yaml
 * modules:
 *   - moduleId: app-module
 *     moduleClass: AcmeBillingAppModule
 *     moduleInputs:
 *       name: acme-billing
 *       costCenter: finance-eu
 * ```
 *
 * @group Modules/App/AcmeBillingApp
 *
 * @limit The name is at most 24 characters; the module refuses a longer one.
 *
 * @limit One billing app per definition file; it never holds more than one app.
 *
 * @losesData Nothing of its own: it holds no data.
 *
 * @replaces Changing `name` gives every node under the app a new id, so everything built from it is created again.
 * `costCenter` changes in place.
 */
@Module<AcmeBillingAppModule>('@acme', AcmeBillingAppModuleSchema)
export class AcmeBillingAppModule extends AModule<AcmeBillingAppModuleSchema, App> {
  /**
   * Creates the billing app, the root every other module hangs off.
   */
  async onInit(inputs: AcmeBillingAppModuleSchema): Promise<App> {
    return new App(inputs.name);
  }
}
