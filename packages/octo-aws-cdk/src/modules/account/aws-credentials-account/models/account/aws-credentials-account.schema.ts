import { AccountSchema, Schema, Validate } from '@quadnix/octo';

/**
 * @internal
 */
export class AwsCredentialsAccountSchema extends AccountSchema {
  @Validate({
    destruct: (value: AwsCredentialsAccountSchema['credentials']): string[] => [
      value.accessKeyId,
      value.secretAccessKey,
    ],
    options: { minLength: 1 },
  })
  credentials = Schema<{ accessKeyId: string; secretAccessKey: string }>();

  /**
   * An endpoint URL per AWS service, as the account module was given them, none when absent. Stored with the
   * account so an app that extends or stores this one reaches the same endpoints.
   */
  @Validate({
    destruct: (value: AwsCredentialsAccountSchema['endpoints']): string[] => Object.values(value!),
    options: { minLength: 1 },
  })
  endpoints? = Schema<Record<string, string>>({});
}
