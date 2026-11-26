import { Account, AccountType, Model } from '@quadnix/octo';
import type { AwsCredentialIdentityProvider } from '@smithy/types';
import { AwsLocalstackAccountSchema } from './aws-localstack-account.schema.js';

/**
 * @internal
 */
@Model<AwsLocalstackAccount>('@octo', 'account', AwsLocalstackAccountSchema, { createsNothing: true })
export class AwsLocalstackAccount extends Account {
  readonly endpoints: NonNullable<AwsLocalstackAccountSchema['endpoints']>;

  /**
   * @internal
   */
  constructor(accountId: string, endpoints: NonNullable<AwsLocalstackAccountSchema['endpoints']>) {
    super(AccountType.AWS, accountId);

    this.endpoints = endpoints;
  }

  /**
   * @internal
   */
  static override async unSynth(account: AwsLocalstackAccountSchema): Promise<AwsLocalstackAccount> {
    return new AwsLocalstackAccount(account.accountId, account.endpoints ?? {});
  }

  /**
   * Localstack accepts any credentials, and by convention they are `test`.
   *
   * @internal
   */
  override getCredentials(): AwsCredentialIdentityProvider {
    return async () => ({
      accessKeyId: 'test',
      secretAccessKey: 'test',
    });
  }

  /**
   * The endpoint URL per AWS service this account was given, empty when every service is reached at AWS's own.
   *
   * @internal
   */
  getEndpoints(): NonNullable<AwsLocalstackAccountSchema['endpoints']> {
    return this.endpoints;
  }

  /**
   * @internal
   */
  override synth(): AwsLocalstackAccountSchema {
    return { ...super.synth(), endpoints: { ...this.endpoints } };
  }
}
