import {
  type Account,
  AccountSchema,
  type Execution,
  ExecutionSchema,
  Schema,
  type Service,
  ServiceSchema,
  Validate,
} from '@quadnix/octo';
import { AwsAccountAnchorSchema } from '../../../anchors/aws-account/aws-account.anchor.schema.js';
import { AwsDynamoDBAnchorSchema } from '../../../anchors/aws-dynamodb/aws-dynamodb.anchor.schema.js';
import { AwsLambdaFunctionAnchorSchema } from '../../../anchors/aws-lambda/aws-lambda-function.anchor.schema.js';
import { AwsS3StorageServiceAnchorSchema } from '../../../anchors/aws-s3-storage-service/aws-s3-storage-service.anchor.schema.js';
import { AwsSecurityGroupAnchorRuleSchema } from '../../../anchors/aws-security-group/aws-security-group.anchor.schema.js';

/**
 * The level of access a server has to a bucket prefix or a table it is granted.
 *
 * @group Modules/Server/AwsServer
 */
export enum AwsServerAccessPermission {
  /**
   * Read-only access.
   */
  READ = 'READ',

  /**
   * Read and write access.
   */
  READ_WRITE = 'READ_WRITE',

  /**
   * Write-only access.
   */
  WRITE = 'WRITE',
}

/**
 * A server's access to one key prefix of an S3 bucket. The prefix must be one the bucket's
 * `AwsS3StorageServiceModule` declares in its `accessPrefixes`.
 *
 * @group Modules/Server/AwsServer
 *
 * @hideconstructor
 */
export class AwsServerS3AccessPrefixSchema {
  /**
   * What the server may do with the objects under the prefix. See {@link AwsServerAccessPermission}.
   */
  @Validate({ options: { regex: /^(READ|READ_WRITE|WRITE)$/ } })
  access = Schema<AwsServerAccessPermission>();

  /**
   * The key prefix within the S3 bucket, e.g. `uploads`.
   */
  @Validate({ options: { minLength: 1 } })
  accessPrefix = Schema<string>();
}

/**
 * A server's access to one DynamoDB table.
 *
 * @group Modules/Server/AwsServer
 *
 * @hideconstructor
 */
export class AwsServerDynamoDBAccessSchema {
  /**
   * What the server may do with the table's items; reading covers the table's indexes too. See
   * {@link AwsServerAccessPermission}.
   */
  @Validate({ options: { regex: /^(READ|READ_WRITE|WRITE)$/ } })
  access = Schema<AwsServerAccessPermission>();

  /**
   * The table, from `AwsDynamoDBServiceModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsDynamoDBAnchorSchema }], NODE_NAME: 'service' },
      },
    },
    {
      destruct: (value: AwsServerDynamoDBAccessSchema['service']): [ServiceSchema] => [value.synth()],
      options: {
        isSchema: { schema: ServiceSchema },
      },
    },
  ])
  service = Schema<Service>();
}

/**
 * A server's right to invoke one Lambda function, directly or through its URL, and to read that URL. The
 * function may be in another account, such as one an imported state holds.
 *
 * @group Modules/Server/AwsServer
 *
 * @hideconstructor
 */
export class AwsServerLambdaAccessSchema {
  /**
   * The execution running the function, from `AwsLambdaExecutionModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsLambdaFunctionAnchorSchema }], NODE_NAME: 'execution' },
      },
    },
    {
      destruct: (value: AwsServerLambdaAccessSchema['execution']): [ExecutionSchema] => [value.synth()],
      options: {
        isSchema: { schema: ExecutionSchema },
      },
    },
  ])
  execution = Schema<Execution>();
}

/**
 * One IAM statement granting a server actions on resources octo does not manage, such as an SES identity
 * made by hand. The statement allows what it names, as written; octo neither checks the actions nor reads
 * the ARNs.
 *
 * @group Modules/Server/AwsServer
 *
 * @hideconstructor
 */
export class AwsServerIamStatementSchema {
  /**
   * The IAM actions allowed, e.g. `lambda:InvokeFunctionUrl`.
   */
  @Validate([
    { options: { minLength: 1 } },
    { destruct: (value: string[]): string[] => value, options: { minLength: 1 } },
  ])
  actions = Schema<string[]>();

  /**
   * The ARNs of the resources the actions are allowed on.
   */
  @Validate([
    { options: { minLength: 1 } },
    { destruct: (value: string[]): string[] => value, options: { minLength: 1 } },
  ])
  resources = Schema<string[]>();
}

/**
 * `AwsServerModuleSchema` is the input schema for the `AwsServerModule` module: what a server's code may
 * reach, and its network rules.
 *
 * @group Modules/Server/AwsServer
 *
 * @hideconstructor
 *
 * @see {@link AwsServerModule} to learn more about the `AwsServerModule` module.
 */
export class AwsServerModuleSchema {
  /**
   * The AWS account the server belongs to.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsAccountAnchorSchema }], NODE_NAME: 'account' },
      },
    },
    {
      destruct: (value: AwsServerModuleSchema['account']): [AccountSchema] => [value.synth()],
      options: {
        isSchema: { schema: AccountSchema },
      },
    },
  ])
  account = Schema<Account>();

  /**
   * The DynamoDB tables the server's code may reach. See {@link AwsServerDynamoDBAccessSchema}.
   */
  @Validate({
    destruct: (value: AwsServerModuleSchema['dynamodb']): AwsServerDynamoDBAccessSchema[] => value!,
    options: { isSchema: { schema: AwsServerDynamoDBAccessSchema } },
  })
  dynamodb? = Schema<AwsServerDynamoDBAccessSchema[]>([]);

  /**
   * IAM statements for what the server's code may reach outside octo. Grant a table, bucket or function
   * octo manages with `dynamodb`, `s3` or `lambda` instead. See {@link AwsServerIamStatementSchema}.
   */
  @Validate({
    destruct: (value: AwsServerModuleSchema['iamStatements']): AwsServerIamStatementSchema[] => value!,
    options: { isSchema: { schema: AwsServerIamStatementSchema } },
  })
  iamStatements? = Schema<AwsServerIamStatementSchema[]>([]);

  /**
   * The Lambda functions the server's code may invoke. See {@link AwsServerLambdaAccessSchema}.
   */
  @Validate({
    destruct: (value: AwsServerModuleSchema['lambda']): AwsServerLambdaAccessSchema[] => value!,
    options: { isSchema: { schema: AwsServerLambdaAccessSchema } },
  })
  lambda? = Schema<AwsServerLambdaAccessSchema[]>([]);

  /**
   * The S3 buckets the server's code may reach, each a bucket and the prefixes in it:
   * * `s3.service` - the bucket, from `AwsS3StorageServiceModule`.
   * * `s3.accessPrefixes` - the prefixes and what the server may do under each. See
   *   {@link AwsServerS3AccessPrefixSchema}.
   */
  @Validate<unknown>([
    {
      destruct: (value: AwsServerModuleSchema['s3']): AwsServerS3AccessPrefixSchema[] =>
        value!.map((v) => v.accessPrefixes).flat(),
      options: { isSchema: { schema: AwsServerS3AccessPrefixSchema } },
    },
    {
      destruct: (value: AwsServerModuleSchema['s3']): Service[] => value!.map((v) => v.service),
      options: {
        isModel: { anchors: [{ schema: AwsS3StorageServiceAnchorSchema }], NODE_NAME: 'service' },
      },
    },
    {
      destruct: (value: AwsServerModuleSchema['s3']): ServiceSchema[] => value!.map((v) => v.service.synth()),
      options: {
        isSchema: { schema: ServiceSchema },
      },
    },
  ])
  s3? = Schema<{ accessPrefixes: AwsServerS3AccessPrefixSchema[]; service: Service }[]>([]);

  /**
   * Network rules for the server, which an execution in a network applies to its security group; a
   * Lambda execution ignores them. See {@link AwsSecurityGroupAnchorRuleSchema}.
   */
  @Validate({
    destruct: (value: AwsServerModuleSchema['securityGroupRules']): AwsSecurityGroupAnchorRuleSchema[] => value!,
    options: { isSchema: { schema: AwsSecurityGroupAnchorRuleSchema } },
  })
  securityGroupRules? = Schema<AwsSecurityGroupAnchorRuleSchema[]>([]);

  /**
   * The server's name, unique in the app, e.g. `checkout`. It is part of the context of the server's
   * deployments and executions.
   */
  @Validate({ options: { minLength: 1 } })
  serverKey = Schema<string>();
}
