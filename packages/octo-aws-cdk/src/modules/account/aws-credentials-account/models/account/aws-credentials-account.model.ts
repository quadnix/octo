import { Account, AccountType, Model } from '@quadnix/octo';
import type { AwsCredentialIdentityProvider } from '@smithy/types';
import { AwsCredentialsAccountSchema } from './aws-credentials-account.schema.js';

/**
 * @internal
 */
@Model<AwsCredentialsAccount>('@octo', 'account', AwsCredentialsAccountSchema, { createsNothing: true })
export class AwsCredentialsAccount extends Account {
  readonly credentials: AwsCredentialsAccountSchema['credentials'];
  readonly endpoints: NonNullable<AwsCredentialsAccountSchema['endpoints']>;

  /**
   * @internal
   */
  constructor(
    accountId: string,
    credentials: AwsCredentialsAccountSchema['credentials'],
    endpoints: NonNullable<AwsCredentialsAccountSchema['endpoints']>,
  ) {
    super(AccountType.AWS, accountId);

    this.credentials = credentials;
    this.endpoints = endpoints;
  }

  /**
   * @internal
   */
  static override async unSynth(account: AwsCredentialsAccountSchema): Promise<AwsCredentialsAccount> {
    return new AwsCredentialsAccount(account.accountId, account.credentials, account.endpoints ?? {});
  }

  /**
   * Resolves the credentials the module was given.
   *
   * @internal
   */
  override getCredentials(): AwsCredentialIdentityProvider {
    return async () => ({
      accessKeyId: this.credentials.accessKeyId,
      secretAccessKey: this.credentials.secretAccessKey,
    });
  }

  /**
   * The endpoint URL per AWS service this account was given, empty when every service is reached at AWS's own.
   *
   * @internal
   */
  getEndpoints(): NonNullable<AwsCredentialsAccountSchema['endpoints']> {
    return this.endpoints;
  }

  /**
   * @internal
   */
  override synth(): AwsCredentialsAccountSchema {
    return {
      accountId: this.accountId,
      accountType: this.accountType,
      credentials: JSON.parse(JSON.stringify(this.credentials)),
      endpoints: { ...this.endpoints },
    };
  }
}
