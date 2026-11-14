import { AModule, Container, Module } from '@quadnix/octo';
import { AwsAccountAnchor } from '../../../anchors/aws-account/aws-account.anchor.js';
import { AwsIniAccountModuleSchema } from './index.schema.js';
import { AwsIniAccount } from './models/account/index.js';

/**
 * `AwsIniAccountModule` is an INI-based AWS account module that provides an implementation for the `Account` model.
 * This module allows you to configure AWS account access using AWS credential profiles from INI files
 * (typically ~/.aws/credentials or ~/.aws/config). It's useful for development environments where
 * credentials are managed through AWS CLI or SDK configuration files.
 *
 * @cost Nothing: an account module creates no resources.
 *
 * @downtime None: it creates no resources.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type App, stub } from '@quadnix/octo';
 * import { AwsIniAccountModule } from '@quadnix/octo-aws-cdk/modules/account/aws-ini-account';
 *
 * octo.loadModule(AwsIniAccountModule, 'my-account-module', {
 *   accountId: '123456789012',
 *   app: stub<App>('${{my-app-module.model.app}}'),
 *   iniProfile: 'development' // Optional, defaults to 'default'
 * });
 * ```
 *
 * @group Modules/Account/AwsIniAccount
 *
 * @keywords aws credentials, aws profile, sso login, aws config file, which aws account
 *
 * @limit The profile's credentials are read on every command. An SSO profile's session expires, and octo refuses
 * to apply with one about to: sign in again with `aws sso login` before a run.
 *
 * @losesData Nothing.
 *
 * @replaces Changing `accountId` moves every resource of the app to the other account: each is deleted in the old
 * account and created in the new.
 *
 * @see {@link AwsIniAccountModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Account](/sdk/octo/class/Account) to learn more about the `Account` model.
 */
@Module<AwsIniAccountModule>('@octo', AwsIniAccountModuleSchema)
export class AwsIniAccountModule extends AModule<AwsIniAccountModuleSchema, AwsIniAccount> {
  /**
   * Creates the account from the named AWS CLI profile, and anchors it for other modules to find.
   */
  async onInit(inputs: AwsIniAccountModuleSchema): Promise<AwsIniAccount> {
    const app = inputs.app;
    const container = Container.getInstance();

    // Create a new account.
    const account = new AwsIniAccount(inputs.accountId, inputs.iniProfile!);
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
