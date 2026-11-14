import { AModule, type Account, Module, ModuleError } from '@quadnix/octo';
import { AwsDynamoDBAnchor } from '../../../anchors/aws-dynamodb/aws-dynamodb.anchor.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { AwsServerlessRegionAnchorSchema } from '../../../anchors/aws-region/aws-serverless-region.anchor.schema.js';
import { AwsDynamoDBServiceModuleSchema } from './index.schema.js';
import { AwsDynamoDBService } from './models/service/index.js';

/**
 * `AwsDynamoDBServiceModule` is a DynamoDB AWS service module that provides an implementation
 * for the `Service` model. It creates a single DynamoDB table with full support for key schemas,
 * indexes, streams, billing modes, and TTL.
 *
 * @cost With `billingMode` `PAY_PER_REQUEST`, DynamoDB bills each read and write (about $0.125 per million reads
 * and $0.625 per million writes in us-east-1), so an idle table costs only its storage. With `PROVISIONED`, it
 * bills the capacity reserved every hour, used or not. Storage is about $0.25 per GB-month, point-in-time recovery
 * adds about $0.20 per GB-month, and a stream is free to write.
 *
 * @downtime None for a change made in place: the table keeps serving while a new global secondary index fills. A
 * replacement deletes the table and creates an empty one.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Region, stub } from '@quadnix/octo';
 * import { AwsDynamoDBServiceModule } from '@quadnix/octo-aws-cdk/modules/service/aws-dynamodb-service';
 *
 * octo.loadModule(AwsDynamoDBServiceModule, 'my-table-module', {
 *   AttributeDefinitions: [{ AttributeName: 'AccountId', AttributeType: 'S' }],
 *   billingMode: { settings: {}, type: 'PAY_PER_REQUEST' },
 *   KeySchema: [{ AttributeName: 'AccountId', KeyType: 'HASH' }],
 *   region: stub<Region>('${{my-region-module.model.region}}'),
 *   TableName: 'my-table',
 * });
 * ```
 *
 * @group Modules/Service/AwsDynamoDBService
 *
 * @keywords nosql database, key value store, document database, table, items, serverless database
 *
 * @limit One global secondary index is added per run, and an existing one never changes: remove it in one run and
 * add its successor in the next. AWS allows 20 global and 5 local secondary indexes on a table.
 *
 * @limit An item holds at most 400 KB. Neither a join nor a query across tables exists: an app that needs them
 * wants a relational database, which this module is not.
 *
 * @limit `DeletionProtectionEnabled` changes in a run that changes nothing else about the table.
 *
 * @losesData Deleting the module, or a change that replaces the table, deletes every item, which octo cannot put
 * back. With `DeletionProtectionEnabled`, AWS refuses the deletion until protection is turned off in a run of its
 * own. With `PointInTimeRecoveryEnabled`, AWS keeps a backup of a deleted table for 35 days.
 *
 * @reference Resources {@link DynamoDBSchema}
 *
 * @replaces Changing `TableName`, `KeySchema`, `LocalSecondaryIndexes` or `region` replaces the table, because
 * DynamoDB fixes them when the table is created. Every other input changes it in place.
 *
 * @see {@link AwsDynamoDBServiceModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Service](/sdk/octo/class/Service) to learn more about the `Service` model.
 */
@Module<AwsDynamoDBServiceModule>('@octo', AwsDynamoDBServiceModuleSchema)
export class AwsDynamoDBServiceModule extends AModule<AwsDynamoDBServiceModuleSchema, AwsDynamoDBService> {
  /**
   * Creates the DynamoDB table service, and anchors its table name for other modules to find.
   */
  async onInit(inputs: AwsDynamoDBServiceModuleSchema): Promise<AwsDynamoDBService> {
    const { awsAccountId, awsRegionId } = await this.registerMetadata(inputs);

    // Create a new DynamoDB.
    const service = new AwsDynamoDBService(inputs.TableName, inputs.region);

    // Add anchors.
    const dynamoDBAnchor = new AwsDynamoDBAnchor(
      'AwsDynamoDBAnchor',
      { awsAccountId, awsRegionId, TableName: inputs.TableName },
      service,
    );
    service.addAnchor(dynamoDBAnchor);

    return service;
  }

  /**
   * Resolves the account and region this table is created in.
   * The region may be networked or serverless; the table only needs its AWS region ID.
   */
  override async registerMetadata(
    inputs: AwsDynamoDBServiceModuleSchema,
  ): Promise<{ awsAccountId: string; awsRegionId: string }> {
    const region = inputs.region;
    const account = region.getParents()['account'][0].to as Account;

    // Get AWS Region ID.
    const [[matchingRegionAnchor], [matchingServerlessRegionAnchor]] = await Promise.all([
      region.getAnchorsMatchingSchema(AwsRegionAnchorSchema, [], { searchBoundaryMembers: false }),
      region.getAnchorsMatchingSchema(AwsServerlessRegionAnchorSchema, [], { searchBoundaryMembers: false }),
    ]);
    const matchingAnchor = matchingRegionAnchor || matchingServerlessRegionAnchor;
    if (!matchingAnchor) {
      throw new ModuleError('Region is not an AWS region!', this.constructor.name);
    }
    const awsRegionId = matchingAnchor.getSchemaInstance().properties.awsRegionId;

    return {
      awsAccountId: account.accountId,
      awsRegionId,
    };
  }
}
