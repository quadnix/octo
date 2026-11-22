import { type Region, RegionSchema, Schema, Validate } from '@quadnix/octo';
import {
  DynamoDBBillingPayPerRequestSchema,
  DynamoDBBillingProvisionedSchema,
  DynamoDBKeySchema,
  DynamoDBSecondaryIndexSchema,
  type IDynamoDBBillingTypes,
} from '../../../resources/dynamodb/index.schema.js';

/**
 * `AwsDynamoDBServiceModuleSchema` is the input schema for the `AwsDynamoDBServiceModule` module: one
 * table, its keys and indexes, how it is billed, and how it is protected. Its fields keep DynamoDB's own
 * names, so the AWS documentation for a table explains each one too.
 *
 * @group Modules/Service/AwsDynamoDBService
 *
 * @hideconstructor
 *
 * @see {@link AwsDynamoDBServiceModule} to learn more about the module.
 */
export class AwsDynamoDBServiceModuleSchema {
  /**
   * The type of every attribute a key or an index names, in `KeySchema`, `LocalSecondaryIndexes` or
   * `GlobalSecondaryIndexes`: each an `AttributeName` and its `AttributeType`, `S` for a string, `N` for a
   * number or `B` for binary. Other attributes of an item need no definition.
   */
  @Validate([
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['AttributeDefinitions']): string[] =>
        value.map((d) => d.AttributeName),
      options: { minLength: 3 },
    },
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['AttributeDefinitions']): string[] =>
        value.map((d) => d.AttributeType),
      options: { regex: /^([BNS])$/ },
    },
  ])
  AttributeDefinitions = Schema<{ AttributeName: string; AttributeType: 'B' | 'N' | 'S' }[]>();

  /**
   * How the table is billed, as a `type` and its `settings`. `PAY_PER_REQUEST` bills each read and write,
   * with an optional `OnDemandThroughput` cap; `PROVISIONED` bills the read and write capacity units you
   * reserve, used or not.
   */
  @Validate<unknown>([
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['billingMode']): DynamoDBBillingPayPerRequestSchema[] => {
        return value.type === 'PAY_PER_REQUEST' ? [value.settings] : [];
      },
      options: { isSchema: { schema: DynamoDBBillingPayPerRequestSchema } },
    },
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['billingMode']): DynamoDBBillingProvisionedSchema[] => {
        return value.type === 'PROVISIONED' ? [value.settings] : [];
      },
      options: { isSchema: { schema: DynamoDBBillingProvisionedSchema } },
    },
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['billingMode']): string[] => [value.type],
      options: { regex: /^(PAY_PER_REQUEST|PROVISIONED)$/ },
    },
  ])
  billingMode = Schema<
    {
      [K in keyof IDynamoDBBillingTypes]: {
        settings: IDynamoDBBillingTypes[K];
        type: K;
      };
    }[keyof IDynamoDBBillingTypes]
  >();

  /**
   * Whether AWS refuses to delete the table. An apply that would delete or replace a protected table
   * fails until this is turned off and applied first. A run that changes it changes nothing else about the
   * table.
   */
  @Validate({
    destruct: (value: AwsDynamoDBServiceModuleSchema['DeletionProtectionEnabled']): string[] => [String(value)],
    options: { regex: /^(true|false)$/ },
  })
  DeletionProtectionEnabled? = Schema<boolean>(false);

  /**
   * Indexes with a key of their own, queried apart from the table. One is added per run, and an existing
   * one never changes.
   */
  @Validate({
    destruct: (value: AwsDynamoDBServiceModuleSchema['GlobalSecondaryIndexes']): DynamoDBSecondaryIndexSchema[] =>
      value || [],
    options: { isSchema: { schema: DynamoDBSecondaryIndexSchema } },
  })
  GlobalSecondaryIndexes? = Schema<DynamoDBSecondaryIndexSchema[]>([]);

  /**
   * The table's primary key: exactly one `HASH` (partition) key, and an optional `RANGE` (sort) key.
   */
  @Validate<unknown>([
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['KeySchema']): DynamoDBKeySchema[][] => [value],
      options: { maxLength: 2, minLength: 1 },
    },
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['KeySchema']): string[] => value.map((k) => k.KeyType),
      options: { regex: /^(HASH|RANGE)$/ },
    },
  ])
  KeySchema = Schema<DynamoDBKeySchema[]>();

  /**
   * Indexes sharing the table's partition key with another sort key. They exist only from the table's
   * creation: adding or changing one replaces the table.
   */
  @Validate({
    destruct: (value: AwsDynamoDBServiceModuleSchema['LocalSecondaryIndexes']): DynamoDBSecondaryIndexSchema[] =>
      value || [],
    options: { isSchema: { schema: DynamoDBSecondaryIndexSchema } },
  })
  LocalSecondaryIndexes? = Schema<DynamoDBSecondaryIndexSchema[]>([]);

  /**
   * Whether AWS keeps continuous backups of the table, from which it can be restored to any second of
   * the last 35 days.
   */
  @Validate({
    destruct: (value: AwsDynamoDBServiceModuleSchema['PointInTimeRecoveryEnabled']): string[] => [String(value)],
    options: { regex: /^(true|false)$/ },
  })
  PointInTimeRecoveryEnabled? = Schema<boolean>(false);

  /**
   * The region the table is created in, as produced by any of the AWS region modules.
   */
  @Validate([
    {
      options: {
        isModel: { NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsDynamoDBServiceModuleSchema['region']): [RegionSchema] => [value.synth()],
      options: { isSchema: { schema: RegionSchema } },
    },
  ])
  region = Schema<Region>();

  /**
   * Turns on the table's change stream, recording each change as its `StreamViewType` says. Replicating
   * the table with `AwsDynamoDBGlobalServiceModule` needs `NEW_AND_OLD_IMAGES`.
   */
  @Validate({
    destruct: (value: AwsDynamoDBServiceModuleSchema['StreamSpecification']): string[] =>
      value ? [value.StreamViewType] : [],
    options: { regex: /^(KEYS_ONLY|NEW_AND_OLD_IMAGES|NEW_IMAGE|OLD_IMAGE)$/ },
  })
  StreamSpecification? = Schema<{
    StreamViewType: 'KEYS_ONLY' | 'NEW_AND_OLD_IMAGES' | 'NEW_IMAGE' | 'OLD_IMAGE';
  } | null>(null);

  /**
   * The table's name, unique in its region: 3 to 255 letters, digits, `_`, `-` and `.`.
   */
  @Validate({ options: { maxLength: 255, minLength: 3, regex: /^[\w.-]+$/ } })
  TableName = Schema<string>();

  /**
   * The attribute holding each item's expiry, as a Unix time in seconds. DynamoDB deletes an item some
   * time after it expires, at no cost.
   */
  @Validate({
    destruct: (value: AwsDynamoDBServiceModuleSchema['timeToLiveAttribute']): string[] => (value ? [value] : []),
    options: { minLength: 3 },
  })
  timeToLiveAttribute? = Schema<string | null>(null);
}
