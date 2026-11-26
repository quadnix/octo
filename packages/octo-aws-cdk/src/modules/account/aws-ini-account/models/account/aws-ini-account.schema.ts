import { AccountSchema, Schema, Validate } from '@quadnix/octo';

/**
 * @internal
 */
export class AwsIniAccountSchema extends AccountSchema {
  /**
   * An endpoint URL per AWS service, as the account module was given them, none when absent. Stored with the
   * account so an app that extends or stores this one reaches the same endpoints.
   */
  @Validate({
    destruct: (value: AwsIniAccountSchema['endpoints']): string[] => Object.values(value!),
    options: { minLength: 1 },
  })
  endpoints? = Schema<Record<string, string>>({});

  @Validate({ options: { minLength: 1 } })
  iniProfile = Schema<string>();
}
