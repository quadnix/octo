import { type App, AppSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `AwsIniAccountModuleSchema` is the input schema for the `AwsIniAccountModule` module: an AWS account
 * octo signs in to through a profile of the AWS CLI's configuration files.
 *
 * @group Modules/Account/AwsIniAccount
 *
 * @hideconstructor
 *
 * @see {@link AwsIniAccountModule} to learn more about the `AwsIniAccountModule` module.
 */
export class AwsIniAccountModuleSchema {
  /**
   * The id of the AWS account the profile signs in to, e.g. `123456789012`. Terraform refuses to run when
   * the profile belongs to another account.
   */
  @Validate({ options: { minLength: 1 } })
  accountId = Schema<string>();

  /**
   * The app the account belongs to.
   */
  @Validate({ options: { isSchema: { schema: AppSchema } } })
  app = Schema<App>();

  /**
   * An endpoint URL per AWS service, to reach a service somewhere other than AWS's own endpoints. Each
   * key is the service's name in the Terraform AWS provider, e.g. `s3`, `ec2` or `sts`.
   */
  @Validate({
    destruct: (value: AwsIniAccountModuleSchema['endpoints']): string[] => Object.values(value!),
    options: { minLength: 1 },
  })
  endpoints? = Schema<Record<string, string>>({});

  /**
   * The profile to sign in with, as `~/.aws/config` or `~/.aws/credentials` names it. Defaults to
   * `default`.
   */
  @Validate({ options: { minLength: 1 } })
  iniProfile? = Schema<string>('default');
}
