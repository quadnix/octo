import { AModule, Container, Module } from '@quadnix/octo';
import { AwsAccountAnchor } from '../../../anchors/aws-account/aws-account.anchor.js';
import { AwsCredentialsAccountModuleSchema } from './index.schema.js';
import { AwsCredentialsAccount } from './models/account/index.js';

/**
 * `AwsCredentialsAccountModule` is a credentials-based AWS account module
 * that provides an implementation for the `Account` model.
 * This module allows you to configure AWS account access using
 * explicit AWS credentials (Access Key ID and Secret Access Key).
 * It supports both real AWS accounts and custom endpoints for testing environments.
 *
 * @cost Nothing: an account module creates no resources.
 *
 * @downtime None: it creates no resources.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type App, stub } from '@quadnix/octo';
 * import { AwsCredentialsAccountModule } from '@quadnix/octo-aws-cdk/modules/account/aws-credentials-account';
 *
 * octo.loadModule(AwsCredentialsAccountModule, 'my-account-module', {
 *   accountId: '123456789012',
 *   app: stub<App>('${{my-app-module.model.app}}'),
 *   credentials: {
 *     accessKeyId: 'EXAMPLE_KEY',
 *     secretAccessKey: 'EXAMPLE_SECRET'
 *   },
 *   endpoints: { s3: 'https://s3.amazonaws.com' }, // Optional
 * });
 * ```
 *
 * @group Modules/Account/AwsCredentialsAccount
 *
 * @keywords aws access key, secret access key, static credentials, ci credentials
 *
 * @limit The access key and secret are long-lived, and anyone who reads them acts as that identity: pass them from
 * the environment, never written into `octo.yaml`.
 *
 * @losesData Nothing.
 *
 * @replaces Changing `accountId` moves every resource of the app to the other account: each is deleted in the old
 * account and created in the new.
 *
 * @see {@link AwsCredentialsAccountModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Account](/sdk/octo/class/Account) to learn more about the `Account` model.
 */
@Module<AwsCredentialsAccountModule>('@octo', AwsCredentialsAccountModuleSchema)
export class AwsCredentialsAccountModule extends AModule<AwsCredentialsAccountModuleSchema, AwsCredentialsAccount> {
  /**
   * Creates the account from the supplied credentials, and anchors it for other modules to find.
   */
  async onInit(inputs: AwsCredentialsAccountModuleSchema): Promise<AwsCredentialsAccount> {
    const app = inputs.app;
    const container = Container.getInstance();

    // Create a new account.
    const account = new AwsCredentialsAccount(inputs.accountId, inputs.credentials);
    app.addAccount(account);

    // Add anchors.
    account.addAnchor(new AwsAccountAnchor('AwsAccountAnchor', { awsAccountId: inputs.accountId }, account));

    // Register any endpoint overrides against the account they belong to.
    const metadata = { awsAccountId: inputs.accountId, package: '@octo' };
    if (Object.keys(inputs.endpoints!).length > 0) {
      container.replaceValue('AwsServiceEndpoints', inputs.endpoints!, { metadata });
    }

    return account;
  }
}
