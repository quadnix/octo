import { fromIni } from '@aws-sdk/credential-provider-ini';
import { fromSso } from '@aws-sdk/token-providers';
import { Account, AccountType, Model } from '@quadnix/octo';
import type { AwsCredentialIdentityProvider } from '@smithy/types';
import { AwsIniAccountSchema } from './aws-ini-account.schema.js';

/**
 * @internal
 */
@Model<AwsIniAccount>('@octo', 'account', AwsIniAccountSchema, { createsNothing: true })
export class AwsIniAccount extends Account {
  readonly endpoints: NonNullable<AwsIniAccountSchema['endpoints']>;
  readonly iniProfile: string;

  /**
   * @internal
   */
  constructor(accountId: string, iniProfile: string, endpoints: NonNullable<AwsIniAccountSchema['endpoints']>) {
    super(AccountType.AWS, accountId);

    this.endpoints = endpoints;
    this.iniProfile = iniProfile;
  }

  /**
   * @internal
   */
  static override async unSynth(account: AwsIniAccountSchema): Promise<AwsIniAccount> {
    return new AwsIniAccount(account.accountId, account.iniProfile, account.endpoints ?? {});
  }

  /**
   * Resolves the named profile out of the shared AWS config files, when it is asked for.
   *
   * @internal
   */
  override getCredentials(): AwsCredentialIdentityProvider {
    return fromIni({ profile: this.iniProfile });
  }

  /**
   * The earlier of when the profile's credentials and, for an SSO profile, its sign-in end. Role
   * credentials renew from the sign-in, so the sign-in is what ends a run.
   *
   * @internal
   */
  override async getCredentialsExpiresAt(): Promise<number | undefined> {
    const credentials = await fromIni({ ignoreCache: true, profile: this.iniProfile })();
    const endTimes = [credentials.expiration?.getTime()];

    // A profile without an SSO session has no sign-in to read, and its credentials resolved above.
    try {
      const token = await fromSso({ profile: this.iniProfile })();
      endTimes.push(token.expiration?.getTime());
    } catch {
      // Not an SSO profile.
    }

    const knownEndTimes = endTimes.filter((endTime) => endTime !== undefined);
    return knownEndTimes.length > 0 ? Math.min(...knownEndTimes) : undefined;
  }

  /**
   * The endpoint URL per AWS service this account was given, empty when every service is reached at AWS's own.
   *
   * @internal
   */
  getEndpoints(): NonNullable<AwsIniAccountSchema['endpoints']> {
    return this.endpoints;
  }

  /**
   * @internal
   */
  override synth(): AwsIniAccountSchema {
    return {
      accountId: this.accountId,
      accountType: this.accountType,
      endpoints: { ...this.endpoints },
      iniProfile: this.iniProfile,
    };
  }
}
