import {
  ATerraformResource,
  Diff,
  DiffAction,
  DiffUtility,
  Resource,
  ResourceError,
  type TerraformModuleScope,
} from '@quadnix/octo';
import {
  DynamoDBBillingPayPerRequestSchema,
  DynamoDBBillingProvisionedSchema,
  DynamoDBSchema,
  DynamoDBSecondaryIndexSchema,
} from './index.schema.js';

/**
 * @internal
 */
export type GlobalSecondaryIndexDiffs = {
  action: 'add' | 'delete';
  properties: DynamoDBSecondaryIndexSchema;
};

/**
 * @internal
 */
export type DynamoDBDiff = {
  billingMode: boolean;
  GlobalSecondaryIndexDiffs: GlobalSecondaryIndexDiffs[];
  StreamSpecification: boolean;
};

/**
 * @internal
 */
@Resource<DynamoDB>('@octo', 'dynamodb', DynamoDBSchema, {
  destroyLosesData: ['aws_dynamodb_table'],
  uniqueProperties: [{ path: 'TableName', within: ['awsAccountId', 'awsRegionId'] }],
})
export class DynamoDB extends ATerraformResource<DynamoDBSchema, DynamoDB> {
  declare properties: DynamoDBSchema['properties'];
  declare response: DynamoDBSchema['response'];

  /**
   * @internal
   */
  constructor(resourceId: string, properties: DynamoDBSchema['properties']) {
    super(resourceId, properties, []);

    // PROVISIONED billing mode requires ProvisionedThroughput.
    if (properties.billingMode.type === 'PROVISIONED' && !properties.billingMode.settings.ProvisionedThroughput) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" requires ProvisionedThroughput when billingMode is PROVISIONED!`,
        this,
      );
    }

    // KeySchema must have valid HASH and RANGE keys defined.
    // Since max array length can be 2, having checked for a HASH key automatically verifies the other key.
    if (properties.KeySchema.filter((s) => s.KeyType === 'HASH').length !== 1) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" must have 1 HASH key, and at max one RANGE key!`,
        this,
      );
    }

    // GSIs KeySchema must have valid HASH and RANGE keys defined.
    // Since max array length can be 2, having checked for a HASH key automatically verifies the other key.
    if (!properties.GlobalSecondaryIndexes.every((i) => i.KeySchema.filter((s) => s.KeyType === 'HASH').length === 1)) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" GSIs must have 1 HASH key, and at max one RANGE key!`,
        this,
      );
    }

    // GSI INCLUDE projection requires NonKeyAttributes.
    if (
      !properties.GlobalSecondaryIndexes.every((i) =>
        i.Projection.ProjectionType === 'INCLUDE' ? i.Projection.NonKeyAttributes?.length : true,
      )
    ) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" GSIs with Projection INCLUDE must specify NonKeyAttribute!`,
        this,
      );
    }

    // GSI NonKeyAttribute length must not exceed 20.
    if (!properties.GlobalSecondaryIndexes.every((i) => (i.Projection.NonKeyAttributes?.length || 0) <= 20)) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" GSIs NonKeyAttribute length must not exceed 20!`,
        this,
      );
    }

    // LSI requires the primary KeySchema to have a RANGE key.
    if (properties.LocalSecondaryIndexes.length > 0 && !properties.KeySchema.some((s) => s.KeyType === 'RANGE')) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" must have a RANGE key in KeySchema when defining LSIs!`,
        this,
      );
    }

    // Each LSI must share the primary table's HASH key.
    const primaryHashKey = properties.KeySchema.find((s) => s.KeyType === 'HASH')!.AttributeName;
    if (
      !properties.LocalSecondaryIndexes.every(
        (i) => i.KeySchema.find((s) => s.KeyType === 'HASH')?.AttributeName === primaryHashKey,
      )
    ) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" LSIs must share the primary table's HASH key!`,
        this,
      );
    }

    // Each LSI must have a RANGE key.
    if (!properties.LocalSecondaryIndexes.every((i) => i.KeySchema.some((s) => s.KeyType === 'RANGE'))) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" LSI KeySchema must contain exactly one HASH and one RANGE key!`,
        this,
      );
    }

    // LSI INCLUDE projection requires NonKeyAttributes.
    if (
      !properties.LocalSecondaryIndexes.every((i) =>
        i.Projection.ProjectionType === 'INCLUDE' ? i.Projection.NonKeyAttributes?.length : true,
      )
    ) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" LSIs with Projection INCLUDE must specify NonKeyAttribute!`,
        this,
      );
    }

    // LSI NonKeyAttribute length must not exceed 20.
    if (!properties.LocalSecondaryIndexes.every((i) => (i.Projection.NonKeyAttributes?.length || 0) <= 20)) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" LSIs NonKeyAttribute length must not exceed 20!`,
        this,
      );
    }

    // Ensure unique IndexNames across LSIs and GSIs.
    const allIndexes = [
      ...properties.GlobalSecondaryIndexes.map((i) => i.IndexName),
      ...properties.LocalSecondaryIndexes.map((i) => i.IndexName),
    ];
    if (allIndexes.length !== new Set(allIndexes).size) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" has duplicate index names across LSIs and GSIs!`,
        this,
      );
    }

    // All attribute names defined in KeySchema, LSIs, or GSIs must appear in AttributeDefinitions.
    const attributeNamesInSchema = [
      ...properties.KeySchema.map((s) => s.AttributeName),
      ...properties.GlobalSecondaryIndexes.flatMap((g) => g.KeySchema.map((s) => s.AttributeName)),
      ...properties.LocalSecondaryIndexes.flatMap((l) => l.KeySchema.map((s) => s.AttributeName)),
    ];
    if (!attributeNamesInSchema.every((n) => properties.AttributeDefinitions.find((d) => d.AttributeName === n))) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" AttributeDefinitions is missing AttributeName referenced in KeySchema, LSIs, or GSIs!`,
        this,
      );
    }

    // There shouldn't be an attribute name defined in AttributeDefinitions that is not referenced in any schema.
    if (properties.AttributeDefinitions.length !== new Set(attributeNamesInSchema).size) {
      throw new ResourceError(
        `DynamoDB table "${properties.TableName}" AttributeDefinitions has definitions not referenced in any schema!`,
        this,
      );
    }
  }

  /**
   * @internal
   */
  override async diff(previous: DynamoDB): Promise<Diff[]> {
    const diffs = await super.diff(previous);

    const globalSecondaryIndexDiffs: GlobalSecondaryIndexDiffs[] = [];
    const currentGSIs = this.properties.GlobalSecondaryIndexes;
    const previousGSIs = previous.properties.GlobalSecondaryIndexes;
    for (const index of previousGSIs) {
      if (!currentGSIs.find((i) => i.IndexName === index.IndexName)) {
        globalSecondaryIndexDiffs.push({ action: 'delete', properties: { ...index } });
      }
    }
    for (const index of currentGSIs) {
      if (!previousGSIs.find((i) => i.IndexName === index.IndexName)) {
        globalSecondaryIndexDiffs.push({ action: 'add', properties: { ...index } });
      }
    }
    if (globalSecondaryIndexDiffs.filter((d) => d.action === 'add').length > 1) {
      throw new ResourceError(
        `DynamoDB table "${this.properties.TableName}" cannot add more than 1 GSI at a time!`,
        this,
      );
    }

    let shouldConsolidateUpdateDiffs = false;
    for (let i = diffs.length - 1; i >= 0; i--) {
      if (diffs[i].field === 'properties') {
        // Consolidate property diffs.
        shouldConsolidateUpdateDiffs = true;
        diffs.splice(i, 1);
      }
    }

    if (shouldConsolidateUpdateDiffs) {
      diffs.push(
        new Diff<DynamoDB, DynamoDBDiff>(this, DiffAction.UPDATE, 'properties', {
          billingMode: !DiffUtility.isObjectDeepEquals(previous.properties.billingMode, this.properties.billingMode),
          GlobalSecondaryIndexDiffs: globalSecondaryIndexDiffs,
          StreamSpecification: !DiffUtility.isObjectDeepEquals(
            previous.properties.StreamSpecification,
            this.properties.StreamSpecification,
          ),
        }),
      );
    }

    return diffs;
  }

  /**
   * @internal
   */
  override async diffProperties(previous: DynamoDB): Promise<Diff[]> {
    // Everything else on the table can be changed in place. A change to anything outside this set
    // recreates it, and the reason names which one, because a table that is about to be destroyed
    // is the moment a reader most needs to know why.
    const changeableInPlace = [
      'AttributeDefinitions',
      'billingMode',
      'DeletionProtectionEnabled',
      'GlobalSecondaryIndexes',
      'PointInTimeRecoveryEnabled',
      'StreamSpecification',
      'timeToLiveAttribute',
    ];
    if (!DiffUtility.isObjectDeepEquals(previous.properties, this.properties, changeableInPlace)) {
      const forceNewKeys = Object.keys(this.properties)
        .filter((k) => !changeableInPlace.includes(k))
        .filter((k) => !DiffUtility.isObjectDeepEquals({ k: previous.properties[k] }, { k: this.properties[k] }))
        .sort();

      return [
        new Diff(
          this,
          DiffAction.REPLACE,
          'resourceId',
          this.getContext(),
          `${forceNewKeys.join(', ')} ${forceNewKeys.length === 1 ? 'is' : 'are'} force-new on ` +
            'aws_dynamodb_table; a change recreates the table',
        ),
      ];
    }

    // AWS changes deletion protection only in an UpdateTable request of its own. Point-in-time recovery
    // changes through a request of its own already.
    if (
      previous.properties.DeletionProtectionEnabled !== this.properties.DeletionProtectionEnabled &&
      !DiffUtility.isObjectDeepEquals(previous.properties, this.properties, [
        'DeletionProtectionEnabled',
        'PointInTimeRecoveryEnabled',
      ])
    ) {
      throw new ResourceError('Change DeletionProtectionEnabled in a run of its own!', this);
    }

    // Existing GSIs cannot be updated.
    const currentGSIs = this.properties.GlobalSecondaryIndexes;
    const previousGSIs = previous.properties.GlobalSecondaryIndexes;
    for (const ci of currentGSIs) {
      const pi = previousGSIs.find((pi) => pi.IndexName === ci.IndexName);
      if (pi && !DiffUtility.isObjectDeepEquals(ci, pi)) {
        throw new ResourceError('Cannot update DynamoDB GSIs immutable properties once it has been created!', this);
      }
    }

    return super.diffProperties(previous);
  }

  /**
   * @internal
   */
  override async toHCL(terraform: TerraformModuleScope): Promise<void> {
    const hashKeyAttr = this.properties.KeySchema.find((s) => s.KeyType === 'HASH')!;
    const rangeKeyAttr = this.properties.KeySchema.find((s) => s.KeyType === 'RANGE');

    const spec: Record<string, unknown> = {
      attribute: this.properties.AttributeDefinitions.map((a) => ({
        name: a.AttributeName,
        type: a.AttributeType,
      })),
      billing_mode: this.properties.billingMode.type,
      deletion_protection_enabled: this.properties.DeletionProtectionEnabled,
      hash_key: hashKeyAttr.AttributeName,
      name: this.properties.TableName,
      point_in_time_recovery: { enabled: this.properties.PointInTimeRecoveryEnabled },
      table_class: this.properties.TableClass,
    };

    if (rangeKeyAttr) {
      spec['range_key'] = rangeKeyAttr.AttributeName;
    }

    if (this.properties.billingMode.type === 'PROVISIONED') {
      const settings = this.properties.billingMode.settings as DynamoDBBillingProvisionedSchema;
      spec['read_capacity'] = settings.ProvisionedThroughput!.ReadCapacityUnits;
      spec['write_capacity'] = settings.ProvisionedThroughput!.WriteCapacityUnits;
    } else {
      const settings = this.properties.billingMode.settings as DynamoDBBillingPayPerRequestSchema;
      if (settings.OnDemandThroughput) {
        spec['on_demand_throughput'] = {
          max_read_request_units: settings.OnDemandThroughput.MaxReadRequestUnits,
          max_write_request_units: settings.OnDemandThroughput.MaxWriteRequestUnits,
        };
      }
      if (settings.WarmThroughput) {
        spec['warm_throughput'] = {
          read_units_per_second: settings.WarmThroughput.ReadUnitsPerSecond,
          write_units_per_second: settings.WarmThroughput.WriteUnitsPerSecond,
        };
      }
    }

    if (this.properties.StreamSpecification) {
      spec['stream_enabled'] = true;
      spec['stream_view_type'] = this.properties.StreamSpecification.StreamViewType;
    }

    if (this.properties.timeToLiveAttribute) {
      spec['ttl'] = {
        attribute_name: this.properties.timeToLiveAttribute,
        enabled: true,
      };
    }

    if (this.properties.GlobalSecondaryIndexes.length > 0) {
      spec['global_secondary_index'] = this.properties.GlobalSecondaryIndexes.map((gsi) => {
        const gsiHashKey = gsi.KeySchema.find((k) => k.KeyType === 'HASH')!;
        const gsiRangeKey = gsi.KeySchema.find((k) => k.KeyType === 'RANGE');
        const gsiSpec: Record<string, unknown> = {
          hash_key: gsiHashKey.AttributeName,
          name: gsi.IndexName,
          projection_type: gsi.Projection.ProjectionType,
        };

        if (gsiRangeKey) {
          gsiSpec['range_key'] = gsiRangeKey.AttributeName;
        }

        if (gsi.Projection.NonKeyAttributes) {
          gsiSpec['non_key_attributes'] = gsi.Projection.NonKeyAttributes;
        }

        if (this.properties.billingMode.type === 'PROVISIONED') {
          const settings = this.properties.billingMode.settings as DynamoDBBillingProvisionedSchema;
          gsiSpec['read_capacity'] = settings.ProvisionedThroughput!.ReadCapacityUnits;
          gsiSpec['write_capacity'] = settings.ProvisionedThroughput!.WriteCapacityUnits;
        } else {
          const settings = this.properties.billingMode.settings as DynamoDBBillingPayPerRequestSchema;
          if (settings.OnDemandThroughput) {
            gsiSpec['on_demand_throughput'] = {
              max_read_request_units: settings.OnDemandThroughput.MaxReadRequestUnits,
              max_write_request_units: settings.OnDemandThroughput.MaxWriteRequestUnits,
            };
          }
          if (settings.WarmThroughput) {
            gsiSpec['warm_throughput'] = {
              read_units_per_second: settings.WarmThroughput.ReadUnitsPerSecond,
              write_units_per_second: settings.WarmThroughput.WriteUnitsPerSecond,
            };
          }
        }

        return gsiSpec;
      });
    }

    if (this.properties.LocalSecondaryIndexes.length > 0) {
      spec['local_secondary_index'] = this.properties.LocalSecondaryIndexes.map((lsi) => {
        const lsiRangeKey = lsi.KeySchema.find((k) => k.KeyType === 'RANGE')!;
        const lsiSpec: Record<string, unknown> = {
          name: lsi.IndexName,
          projection_type: lsi.Projection.ProjectionType,
          range_key: lsiRangeKey.AttributeName,
        };

        if (lsi.Projection.NonKeyAttributes) {
          lsiSpec['non_key_attributes'] = lsi.Projection.NonKeyAttributes;
        }

        return lsiSpec;
      });
    }

    const dynamoDBOctoResource = terraform.addOctoTerraformResource(this as DynamoDB, {
      provider: { accountId: this.properties.awsAccountId, regionId: this.properties.awsRegionId },
    });

    const dynamoDBTFResource = dynamoDBOctoResource.addTerraformResource('aws_dynamodb_table', this.resourceId, spec);
    dynamoDBOctoResource.output({
      TableArn: terraform.raw(`${dynamoDBTFResource.address}.arn`),
    });

    if (Object.keys(this.tags).length > 0) {
      dynamoDBTFResource.attribute('tags', this.tags);
    }
  }
}
