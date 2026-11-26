import { Schema, Validate } from '@quadnix/octo';

/**
 * The inputs of `AcmeBillingAppModule`: the name of the billing app, and the cost center its spend is charged to.
 *
 * @group Modules/App/AcmeBillingApp
 */
export class AcmeBillingAppModuleSchema {
  /**
   * The cost center the billing app's spend is charged to, e.g. `finance-eu`. It only labels the app and is
   * reported in the module's metadata; it can change at any time.
   */
  costCenter = Schema<string>('finance');

  /**
   * The billing app's name, e.g. `acme-billing`. At most 24 characters, since every resource name is built from it.
   */
  @Validate({ options: { maxLength: 24, minLength: 1 } })
  name = Schema<string>();
}
