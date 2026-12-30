import { BaseResourceSchema, Schema, Validate } from '@quadnix/octo';

/**
 * One replica of a global table, and the account and region it lives in.
 *
 * @group Resources/DynamoDBGlobal
 *
 * @hideconstructor
 */
export class DynamoDBGlobalReplicaSchema {
  @Validate({ options: { minLength: 1 } })
  awsAccountId = Schema<string>();

  @Validate({ options: { minLength: 1 } })
  awsRegionId = Schema<string>();

  @Validate({
    destruct: (value: DynamoDBGlobalReplicaSchema['tags']): string[] =>
      value ? [...Object.keys(value), ...Object.values(value)] : [],
    options: { minLength: 1 },
  })
  tags? = Schema<{ [key: string]: string }>({});
}

/**
 * The `DynamoDBGlobalSchema` class is the schema for the `DynamoDBGlobal` resource,
 * which represents an AWS DynamoDB global table.
 * Terraform provisions it as
 * [`aws_dynamodb_table_replica`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/dynamodb_table_replica).
 *
 * @group Resources/DynamoDBGlobal
 *
 * @hideconstructor
 *
 * @overrideProperty parents - This resource has parents.
 * ```mermaid
 * graph TD;
 *   dynamodb((DynamoDB)) --> dynamodb_global((DynamoDB<br>Global))
 * ```
 * @overrideProperty resourceId - The resource id is of format `dynamodb-global-<table-name>`
 */
export class DynamoDBGlobalSchema extends BaseResourceSchema {
  /**
   * Input properties.
   * * `properties.DeletionProtectionEnabled` - Flag to enable delete protection on every replica.
   * * `properties.PointInTimeRecoveryEnabled` - Flag to enable point-in-time recovery on every replica.
   * * `properties.replicas` - List of replicas, each with a unique combination of `awsAccountId` and `awsRegionId`.
   */
  @Validate<unknown>([
    {
      // DeletionProtectionEnabled and PointInTimeRecoveryEnabled must each be true or false.
      destruct: (value: DynamoDBGlobalSchema['properties']): string[] => [
        String(value.DeletionProtectionEnabled),
        String(value.PointInTimeRecoveryEnabled),
      ],
      options: { regex: /^(true|false)$/ },
    },
    {
      // At least 1 replica is required.
      destruct: (value: DynamoDBGlobalSchema['properties']): DynamoDBGlobalReplicaSchema[][] => [value.replicas],
      options: { minLength: 1 },
    },
    {
      // replicas must match DynamoDBGlobalReplicaSchema schema.
      destruct: (value: DynamoDBGlobalSchema['properties']): DynamoDBGlobalReplicaSchema[] => value.replicas,
      options: { isSchema: { schema: DynamoDBGlobalReplicaSchema } },
    },
  ])
  override properties = Schema<{
    DeletionProtectionEnabled: boolean;
    PointInTimeRecoveryEnabled: boolean;
    replicas: DynamoDBGlobalReplicaSchema[];
  }>();

  /**
   * Saved response. Flat map keyed by `<accountId>:<regionId>:<field>`.
   * * `response["<accountId>:<regionId>:TableArn"]` - The table ARN for that replica.
   */
  @Validate({
    destruct: (value: DynamoDBGlobalSchema['response']): string[] => {
      return value ? Object.values(value).filter(Boolean) : [];
    },
    options: { minLength: 1 },
  })
  override response = Schema<{ [key: string]: string }>();
}
