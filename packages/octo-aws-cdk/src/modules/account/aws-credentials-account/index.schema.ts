import { type App, AppSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `AwsCredentialsAccountModuleSchema` is the input schema for the `AwsCredentialsAccountModule` module:
 * an AWS account octo signs in to with an access key and its secret.
 *
 * @group Modules/Account/AwsCredentialsAccount
 *
 * @hideconstructor
 *
 * @see {@link AwsCredentialsAccountModule} to learn more about the `AwsCredentialsAccountModule` module.
 */
export class AwsCredentialsAccountModuleSchema {
  /**
   * The id of the AWS account the credentials sign in to, e.g. `123456789012`. Terraform refuses to run
   * when the credentials belong to another account.
   */
  @Validate({ options: { minLength: 1 } })
  accountId = Schema<string>();

  /**
   * The app the account belongs to.
   */
  @Validate({ options: { isSchema: { schema: AppSchema } } })
  app = Schema<App>();

  /**
   * The access key of an IAM user or role in the account, as `accessKeyId` and `secretAccessKey`. Pass
   * them from the environment, e.g. `${{env.AWS_SECRET_ACCESS_KEY}}`, never written into `octo.yaml`.
   */
  @Validate({
    destruct: (value: AwsCredentialsAccountModuleSchema['credentials']): string[] => [
      value.accessKeyId,
      value.secretAccessKey,
    ],
    options: { minLength: 1 },
  })
  credentials = Schema<{ accessKeyId: string; secretAccessKey: string }>();

  /**
   * An endpoint URL per AWS service, to reach a service somewhere other than AWS's own endpoints. Each
   * key is the service's name in the Terraform AWS provider, e.g. `s3`, `ec2` or `sts`.
   */
  @Validate({
    destruct: (value: AwsCredentialsAccountModuleSchema['endpoints']): string[] => Object.values(value!),
    options: { minLength: 1 },
  })
  endpoints? = Schema<Record<string, string>>({});
}
