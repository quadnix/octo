import { type App, AppSchema, Schema, Validate } from '@quadnix/octo';

/**
 * `AwsMotoAccountModuleSchema` is the input schema for the `AwsMotoAccountModule` module: an AWS account
 * emulated by a Moto server, for tests.
 *
 * @group Modules/Account/AwsMotoAccount
 *
 * @hideconstructor
 *
 * @see {@link AwsMotoAccountModule} to learn more about the `AwsMotoAccountModule` module.
 */
export class AwsMotoAccountModuleSchema {
  /**
   * The app the account belongs to.
   */
  @Validate({ options: { isSchema: { schema: AppSchema } } })
  app = Schema<App>();

  /**
   * An endpoint URL per AWS service, where the Moto server serves it. Each key is the service's name in
   * the Terraform AWS provider, e.g. `s3`, `ec2` or `sts`.
   */
  @Validate({
    destruct: (value: AwsMotoAccountModuleSchema['endpoints']): string[] => Object.values(value!),
    options: { minLength: 1 },
  })
  endpoints? = Schema<Record<string, string>>({});
}
