import { DependencyRelationship, DiffAction, MatchingResource } from '@quadnix/octo';
import { DynamoDB } from '../dynamodb/dynamodb.resource.js';
import type { DynamoDBSchema } from '../dynamodb/index.schema.js';
import { DynamoDBGlobal } from './dynamodb-global.resource.js';
import type { DynamoDBGlobalSchema } from './index.schema.js';

function createDynamoDB(): DynamoDB {
  return new DynamoDB('dynamodb-accounts', {
    AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }],
    awsAccountId: '123456789012',
    awsRegionId: 'us-east-1',
    billingMode: { settings: {}, type: 'PAY_PER_REQUEST' },
    GlobalSecondaryIndexes: [],
    KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
    LocalSecondaryIndexes: [],
    TableName: 'accounts',
  } as unknown as DynamoDBSchema['properties']);
}

describe('DynamoDBGlobal UT', () => {
  describe('constructor()', () => {
    it('should order itself against the table it replicates', () => {
      const dynamoDB = createDynamoDB();
      const dynamoDBGlobal = new DynamoDBGlobal(
        'dynamodb-global-accounts',
        { replicas: [] } as unknown as DynamoDBGlobalSchema['properties'],
        [new MatchingResource<DynamoDBSchema>(dynamoDB)],
      );

      const globalToTable = dynamoDBGlobal.getDependency(dynamoDB, DependencyRelationship.CHILD)!;
      const tableToGlobal = dynamoDB.getDependency(dynamoDBGlobal, DependencyRelationship.PARENT)!;

      // The table exists, with its latest settings, before its replicas change.
      for (const action of [DiffAction.UPDATE, DiffAction.DELETE]) {
        expect(globalToTable.hasMatchingBehavior('properties', action, 'resourceId', DiffAction.ADD)).toBe(true);
        expect(globalToTable.hasMatchingBehavior('properties', action, 'properties', DiffAction.UPDATE)).toBe(true);
        expect(globalToTable.hasMatchingBehavior('properties', action, 'tags', DiffAction.UPDATE)).toBe(true);
      }

      // The replicas change before the table is deleted.
      expect(tableToGlobal.hasMatchingBehavior('resourceId', DiffAction.DELETE, 'properties', DiffAction.UPDATE)).toBe(
        true,
      );
      expect(tableToGlobal.hasMatchingBehavior('resourceId', DiffAction.DELETE, 'properties', DiffAction.DELETE)).toBe(
        true,
      );
    });
  });
});
