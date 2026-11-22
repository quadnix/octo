import { type App, AppSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `AwsLocalstackAccountModuleSchema` is the input schema for the `AwsLocalstackAccountModule` module: an
 * AWS account emulated by LocalStack on your machine, for development and tests.
 *
 * @group Modules/Account/AwsLocalstackAccount
 *
 * @hideconstructor
 *
 * @see {@link AwsLocalstackAccountModule} to learn more about the `AwsLocalstackAccountModule` module.
 */
export class AwsLocalstackAccountModuleSchema {
  /**
   * The app the account belongs to.
   */
  @Validate({ options: { isSchema: { schema: AppSchema } } })
  app = Schema<App>();

  /**
   * An endpoint URL per AWS service, where LocalStack serves it. Each key is the service's name in the
   * Terraform AWS provider, e.g. `s3`, `ec2` or `sts`.
   */
  @Validate({
    destruct: (value: AwsLocalstackAccountModuleSchema['endpoints']): string[] => Object.values(value!),
    options: { minLength: 1 },
  })
  endpoints? = Schema<Record<string, string>>({});
}
