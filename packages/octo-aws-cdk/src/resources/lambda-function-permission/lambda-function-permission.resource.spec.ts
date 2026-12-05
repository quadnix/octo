import { MatchingResource } from '@quadnix/octo';
import { CloudWatchLogGroup } from '../cloudwatch-log-group/cloudwatch-log-group.resource.js';
import { EcrImage } from '../ecr/ecr-image.resource.js';
import { EcrImageTag } from '../ecr-image-tag/ecr-image-tag.resource.js';
import { IamRole } from '../iam-role/iam-role.resource.js';
import { LambdaFunction } from '../lambda-function/lambda-function.resource.js';
import { LambdaFunctionPermission } from './lambda-function-permission.resource.js';

function createLambdaFunctionPermission(roleName = 'ExecutionRole-backend'): LambdaFunctionPermission {
  const iamRole = new IamRole({
    awsAccountId: '123456789012',
    policies: [
      { policy: 'lambda.amazonaws.com', policyId: 'LambdaAssumeRolePolicy', policyType: 'assume-role-policy' },
    ],
    rolename: roleName,
  });

  const functionRole = new IamRole({
    awsAccountId: '999999999999',
    policies: [
      { policy: 'lambda.amazonaws.com', policyId: 'LambdaAssumeRolePolicy', policyType: 'assume-role-policy' },
    ],
    rolename: 'ExecutionRole-commons-billing',
  });
  const ecrImage = new EcrImage({
    awsAccountId: '999999999999',
    awsRegionId: 'us-east-1',
    imageId: 'commons/billing',
    imageTagsToKeep: 5,
  });
  const ecrImageTag = new EcrImageTag(
    {
      architecture: 'arm64',
      awsAccountId: '999999999999',
      awsRegionId: 'us-east-1',
      buildArguments: {},
      buildSecrets: {},
      dockerfileDirectory: 'images/billing',
      dockerfileName: 'Dockerfile',
      imageId: 'commons/billing',
      imageTag: '0.0.1',
    },
    [new MatchingResource(ecrImage)],
  );
  const logGroup = new CloudWatchLogGroup({
    awsAccountId: '999999999999',
    awsRegionId: 'us-east-1',
    logGroupName: '/aws/lambda/commons-billing',
    retentionInDays: 30,
  });
  const lambdaFunction = new LambdaFunction(
    {
      architecture: 'arm64',
      awsAccountId: '999999999999',
      awsRegionId: 'us-east-1',
      environmentVariables: {},
      functionName: 'commons-billing',
      imageCommand: [],
      invokeMode: 'BUFFERED',
      memoryInMegabytes: 512,
      reservedConcurrency: null,
      timeoutInSeconds: 30,
    },
    [new MatchingResource(functionRole), new MatchingResource(ecrImageTag), new MatchingResource(logGroup)],
  );

  return new LambdaFunctionPermission(
    { awsAccountId: '999999999999', awsRegionId: 'us-east-1', functionName: 'commons-billing', roleName },
    [new MatchingResource(iamRole), new MatchingResource(lambdaFunction)],
  );
}

describe('LambdaFunctionPermission UT', () => {
  describe('diffProperties()', () => {
    it('should report nothing when nothing moved', async () => {
      expect(await createLambdaFunctionPermission().diffProperties(createLambdaFunctionPermission())).toEqual([]);
    });

    it('should replace when the role moves', async () => {
      const diffs = await createLambdaFunctionPermission('ExecutionRole-other').diffProperties(
        createLambdaFunctionPermission(),
      );

      expect(diffs.map((d) => `${d.action} ${d.field}`)).toEqual(['replace resourceId']);
    });
  });

  describe('declaration', () => {
    it('should declare the account and region it lives in, and what makes it unique', () => {
      expect(LambdaFunctionPermission.PROVIDER).toEqual({ accountId: 'awsAccountId', regionId: 'awsRegionId' });
      expect(LambdaFunctionPermission.UNIQUE_BY).toEqual([{ parent: 'iam-role' }, { parent: 'lambda-function' }]);
    });
  });

  describe('toHCL()', () => {
    it('should admit the role to the function through its URL, in the function account, once IAM has spread it', async () => {
      const emitted: { name: string; spec: any; type: string }[] = [];
      const terraform = {
        addOctoTerraformResource: (): unknown => {
          return {
            addTerraformResource: (type: string, name: string, spec: unknown): void => {
              emitted.push({ name, spec, type });
            },
          };
        },
        getRef: (resource: MatchingResource<any>, key: string): string => `${resource.getActual().resourceId}.${key}`,
        mapAttr: (value: Record<string, unknown>): Record<string, unknown> => value,
      };

      await createLambdaFunctionPermission().toHCL(terraform as any);

      expect(emitted).toMatchInlineSnapshot(`
       [
         {
           "name": "lambda-function-permission-8329a80e_role_propagation",
           "spec": {
             "create_duration": "10s",
             "triggers": {
               "role_arn": "iam-role-589a4529.Arn",
             },
           },
           "type": "time_sleep",
         },
         {
           "name": "lambda-function-permission-8329a80e",
           "spec": {
             "action": "lambda:InvokeFunctionUrl",
             "function_name": "lambda-function-a166e486.FunctionName",
             "function_url_auth_type": "AWS_IAM",
             "principal": "iam-role-589a4529.Arn",
             "statement_id": "AllowFunctionUrlInvokeFrom-ExecutionRole-backend",
           },
           "type": "aws_lambda_permission",
         },
         {
           "name": "lambda-function-permission-8329a80e_invoke",
           "spec": {
             "action": "lambda:InvokeFunction",
             "function_name": "lambda-function-a166e486.FunctionName",
             "invoked_via_function_url": true,
             "principal": "iam-role-589a4529.Arn",
             "statement_id": "AllowInvokeViaFunctionUrlFrom-ExecutionRole-backend",
           },
           "type": "aws_lambda_permission",
         },
       ]
      `);
    });
  });
});
