import { AModule, Container, Module } from '@quadnix/octo';
import { AwsAccountAnchor } from '../../../anchors/aws-account/aws-account.anchor.js';
import { AwsMotoAccountModuleSchema } from './index.schema.js';
import { AwsMotoAccount } from './models/account/index.js';

/**
 * `AwsMotoAccountModule` is a Moto-based AWS account module that provides an implementation for the `Account` model.
 * This module is specifically designed for testing environments using the Moto library,
 * creating an AWS account with mock credentials and endpoints for unit testing.
 *
 * @cost Nothing: Moto runs on your machine and AWS bills nothing.
 *
 * @downtime None: it creates no resources.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type App, stub } from '@quadnix/octo';
 * import { AwsMotoAccountModule } from '@quadnix/octo-aws-cdk/modules/account/aws-moto-account';
 *
 * octo.loadModule(AwsMotoAccountModule, 'my-account-module', {
 *   app: stub<App>('${{my-app-module.model.app}}'),
 *   endpoints: { s3: 'http://localhost:5000', sts: 'http://localhost:5000' },
 * });
 * ```
 *
 * @group Modules/Account/AwsMotoAccount
 *
 * @keywords moto, mock aws, unit tests, test without aws
 *
 * @limit Only what Moto emulates can be built; it is for tests, not for running an app.
 *
 * @losesData Nothing of its own; Moto forgets what it holds when it stops.
 *
 * @replaces Nothing: it creates no resources.
 *
 * @see {@link AwsMotoAccountModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Account](/sdk/octo/class/Account) to learn more about the `Account` model.
 */
@Module<AwsMotoAccountModule>('@octo', AwsMotoAccountModuleSchema)
export class AwsMotoAccountModule extends AModule<AwsMotoAccountModuleSchema, AwsMotoAccount> {
  /**
   * Creates the Moto account under a fixed account ID, and anchors it for other modules to find.
   */
  async onInit(inputs: AwsMotoAccountModuleSchema): Promise<AwsMotoAccount> {
    const app = inputs.app;
    const container = Container.getInstance();

    // Create a new account.
    const accountId: string = '123456789012';
    const account = new AwsMotoAccount(accountId);
    app.addAccount(account);

    // Add anchors.
    account.addAnchor(new AwsAccountAnchor('AwsAccountAnchor', { awsAccountId: accountId }, account));

    // Register any endpoint overrides against the account they belong to.
    const metadata = { awsAccountId: accountId, package: '@octo' };
    if (Object.keys(inputs.endpoints!).length > 0) {
      container.replaceValue('AwsServiceEndpoints', inputs.endpoints!, { metadata });
    }

    return account;
  }
}
