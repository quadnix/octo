import { Account, AccountType, Model } from '@quadnix/octo';
import type { AwsCredentialIdentityProvider } from '@smithy/types';
import { AwsMotoAccountSchema } from './aws-moto-account.schema.js';

/**
 * @internal
 */
@Model<AwsMotoAccount>('@octo', 'account', AwsMotoAccountSchema, { createsNothing: true })
export class AwsMotoAccount extends Account {
  readonly endpoints: NonNullable<AwsMotoAccountSchema['endpoints']>;

  /**
   * @internal
   */
  constructor(accountId: string, endpoints: NonNullable<AwsMotoAccountSchema['endpoints']>) {
    super(AccountType.AWS, accountId);

    this.endpoints = endpoints;
  }

  /**
   * @internal
   */
  static override async unSynth(account: AwsMotoAccountSchema): Promise<AwsMotoAccount> {
    return new AwsMotoAccount(account.accountId, account.endpoints ?? {});
  }

  /**
   * Moto accepts any credentials, and by convention they are `test`.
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
  getEndpoints(): NonNullable<AwsMotoAccountSchema['endpoints']> {
    return this.endpoints;
  }

  /**
   * @internal
   */
  override synth(): AwsMotoAccountSchema {
    return { ...super.synth(), endpoints: { ...this.endpoints } };
  }
}
