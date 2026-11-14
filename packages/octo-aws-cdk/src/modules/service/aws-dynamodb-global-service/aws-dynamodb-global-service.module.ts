import { isDeepStrictEqual } from 'node:util';
import { AModule, Module, ModuleError } from '@quadnix/octo';
import { AwsDynamoDBGlobalAnchor } from '../../../anchors/aws-dynamodb/aws-dynamodb-global.anchor.js';
import { AwsDynamoDBAnchorSchema } from '../../../anchors/aws-dynamodb/aws-dynamodb.anchor.schema.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { AwsDynamoDBGlobalServiceModuleSchema } from './index.schema.js';
import { AwsDynamoDBGlobalService } from './models/service/index.js';

/**
 * `AwsDynamoDBGlobalServiceModule` is a global DynamoDB AWS service module that provides an implementation
 * for the `Service` model. It manages replicas of a global DynamoDB table. The global table sits under
 * the table it replicates, with an edge to each region it is replicated into.
 *
 * @cost Each replica bills as a table of its own in its region: its storage, its reads, and every write, since
 * each write to the table is written again in each replica. Data sent between regions is billed per GB on top.
 *
 * @downtime None: adding or removing a replica leaves the table and the other replicas serving.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Region, type Service, stub } from '@quadnix/octo';
 * import { AwsDynamoDBGlobalServiceModule } from '@quadnix/octo-aws-cdk/modules/service/aws-dynamodb-global-service';
 *
 * octo.loadModule(AwsDynamoDBGlobalServiceModule, 'my-global-table-module', {
 *   dynamoDBService: stub<Service>('${{my-dynamodb-module.model.service}}'),
 *   replicas: [{ region: stub<Region>('${{my-replica-region-module.model.region}}'), tags: { key1: 'value1' } }],
 * });
 * ```
 *
 * @group Modules/Service/AwsDynamoDBGlobalService
 *
 * @keywords multi-region database, global table, replicate across regions, active-active, disaster recovery, low
 * latency for users abroad
 *
 * @limit The table being replicated must stream both images of a change: `StreamSpecification` of
 * `AwsDynamoDBServiceModule` set to `NEW_AND_OLD_IMAGES`. A replica cannot be in the table's own AWS region.
 *
 * @losesData Removing a replica deletes that region's copy, while the table and the other replicas keep every
 * item. Deleting the table in `AwsDynamoDBServiceModule` is what loses the data.
 *
 * @reference Resources {@link DynamoDBGlobalSchema}
 *
 * @replaces Nothing: replicas are added and removed one at a time, and the table itself follows
 * `AwsDynamoDBServiceModule`.
 *
 * @see {@link AwsDynamoDBGlobalServiceModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Service](/sdk/octo/class/Service) to learn more about the `Service` model.
 */
@Module<AwsDynamoDBGlobalServiceModule>('@octo', AwsDynamoDBGlobalServiceModuleSchema)
export class AwsDynamoDBGlobalServiceModule extends AModule<
  AwsDynamoDBGlobalServiceModuleSchema,
  AwsDynamoDBGlobalService
> {
  /**
   * Validates the replica regions, creates the global table service over an existing DynamoDB table,
   * and anchors it for its replicas.
   */
  async onInit(inputs: AwsDynamoDBGlobalServiceModuleSchema): Promise<AwsDynamoDBGlobalService> {
    const { tableName } = await this.registerMetadata(inputs);

    // Validate replica regions.
    const tableRegions = (inputs.dynamoDBService.getParents()['region'] || []).map((d) => d.to);
    const replicaTagsByAwsRegionId: { [awsRegionId: string]: { [key: string]: string } } = {};
    for (const { region, tags = {} } of inputs.replicas) {
      if (tableRegions.includes(region)) {
        throw new ModuleError(
          `Replica region "${region.regionId}" is the region the table sits in!`,
          this.constructor.name,
        );
      }

      const [matchingAnchor] = await region.getAnchorsMatchingSchema(AwsRegionAnchorSchema, [], {
        searchBoundaryMembers: false,
      });
      const awsRegionId = matchingAnchor.getSchemaInstance().properties.awsRegionId;
      if (awsRegionId in replicaTagsByAwsRegionId && !isDeepStrictEqual(replicaTagsByAwsRegionId[awsRegionId], tags)) {
        throw new ModuleError(
          `Replicas in AWS region "${awsRegionId}" share one table, so they must have the same tags!`,
          this.constructor.name,
        );
      }
      replicaTagsByAwsRegionId[awsRegionId] = tags;
    }

    // Create a new global DynamoDB.
    const service = new AwsDynamoDBGlobalService(tableName, inputs.dynamoDBService);
    for (const { region } of inputs.replicas) {
      service.addReplicaRegion(region);
    }

    // Add anchors.
    const dynamoDBGlobalAnchor = new AwsDynamoDBGlobalAnchor(
      'AwsDynamoDBGlobalAnchor',
      { TableName: tableName },
      service,
    );
    service.addAnchor(dynamoDBGlobalAnchor);

    return service;
  }

  /**
   * Resolves the name of the table being replicated.
   */
  override async registerMetadata(inputs: AwsDynamoDBGlobalServiceModuleSchema): Promise<{ tableName: string }> {
    const dynamoDBService = inputs.dynamoDBService;

    // Get AWS DynamoDB table name.
    const [matchingAnchor] = await dynamoDBService.getAnchorsMatchingSchema(AwsDynamoDBAnchorSchema, [], {
      searchBoundaryMembers: false,
    });
    const tableName = matchingAnchor.getSchemaInstance().properties.TableName;

    return {
      tableName,
    };
  }
}
