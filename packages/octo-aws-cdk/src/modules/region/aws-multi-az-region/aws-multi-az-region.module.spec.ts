import { TestContainer, TestModuleContainer, stub } from '@quadnix/octo';
import type { AwsAccountAnchorSchema } from '../../../anchors/aws-account/aws-account.anchor.schema.js';
import { AwsMultiAzRegionId } from './index.schema.js';
import { AwsMultiAzRegionModule } from './index.js';

async function setup(testModuleContainer: TestModuleContainer): Promise<void> {
  const {
    account: [account],
  } = await testModuleContainer.createTestModels('testModule', { account: ['aws,123'], app: ['test-app'] });

  account.addAnchor(
    testModuleContainer.createTestAnchor<AwsAccountAnchorSchema>('AwsAccountAnchor', { awsAccountId: '123' }, account),
  );
}

describe('AwsMultiAzRegionModule UT', () => {
  let testModuleContainer: TestModuleContainer;

  beforeEach(async () => {
    const container = await TestContainer.create({ mocks: [] }, { factoryTimeoutInMs: 500 });

    testModuleContainer = new TestModuleContainer(container);
    await testModuleContainer.initialize();

    testModuleContainer.registerTerraformConfig({
      providers: { aws: { minVersion: '5.49', source: 'hashicorp/aws' } },
    });
    testModuleContainer.registerTerraformProvider('aws', '123', 'us-east-1');
  });

  afterEach(async () => {
    await testModuleContainer.reset();
    await TestContainer.reset();
  });

  it('should call correct actions', async () => {
    await setup(testModuleContainer);
    const runModulesGenerator = testModuleContainer.runModules<AwsMultiAzRegionModule>(
      {
        inputs: {
          account: stub('${{testModule.model.account}}'),
          name: 'test-region',
          regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
          vpcCidrBlock: '10.0.0.0/16',
        },
        moduleId: 'region',
        type: AwsMultiAzRegionModule,
      },
      { filterByModuleIds: ['region'], terraformTarget: 'skip' },
    );

    const { hclRender, modelTransaction, resourceDiffs } = (await runModulesGenerator.next()).value!;
    expect(hclRender).toMatchInlineSnapshot(`
     "# region/main.tf
     terraform {
       required_version = ">= 1.6.0"
       required_providers {
         aws = {
           source = "hashicorp/aws"
           version = ">= 5.49"
         }
       }
     }

     provider "aws" {
       alias = "_123-us-east-1"
       region = "us-east-1"
       allowed_account_ids = ["123"]
     }

     resource "aws_vpc" "vpc-043f876d" {
       provider = aws._123-us-east-1
       cidr_block = "10.0.0.0/16"
       enable_dns_hostnames = true
       enable_dns_support = true
       instance_tenancy = "default"
     }

     resource "aws_internet_gateway" "internet-gateway-ed64b666" {
       provider = aws._123-us-east-1
       vpc_id = aws_vpc.vpc-043f876d.id
     }

     # region/outputs.tf
     output "vpc-043f876d-VpcArn" {
       value = aws_vpc.vpc-043f876d.arn
     }

     output "vpc-043f876d-VpcId" {
       value = aws_vpc.vpc-043f876d.id
     }

     output "internet-gateway-ed64b666-InternetGatewayArn" {
       value = aws_internet_gateway.internet-gateway-ed64b666.arn
     }

     output "internet-gateway-ed64b666-InternetGatewayId" {
       value = aws_internet_gateway.internet-gateway-ed64b666.id
     }

     # region/terragrunt.hcl
     remote_state {
       backend = "local"
       generate = {
         path      = "backend.tf"
         if_exists = "overwrite_terragrunt"
       }
       config = {
         path = "\${get_terragrunt_dir()}/terraform.tfstate"
       }
     }

     # region/variables.tf
     <empty>"
    `);
    expect(testModuleContainer.mapTransactionActions(modelTransaction)).toMatchInlineSnapshot(`
     [
       [
         "AddAwsMultiAzRegionModelAction",
       ],
     ]
    `);
    expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
     [
       "+ @octo/vpc=vpc-043f876d",
       "+ @octo/internet-gateway=internet-gateway-ed64b666",
     ]
    `);
  });

  it('should CUD', async () => {
    await setup(testModuleContainer);
    await testModuleContainer
      .runModules<AwsMultiAzRegionModule>(
        {
          inputs: {
            account: stub('${{testModule.model.account}}'),
            name: 'test-region',
            regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
            vpcCidrBlock: '10.0.0.0/16',
          },
          moduleId: 'region',
          type: AwsMultiAzRegionModule,
        },
        { terraformTarget: 'skip' },
      )
      .next();

    await setup(testModuleContainer);
    const { hclDiff, resourceDiffs } = (
      await testModuleContainer
        .runModules<AwsMultiAzRegionModule>(
          {
            hidden: true,
            inputs: {
              account: stub('${{testModule.model.account}}'),
              name: 'test-region',
              regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
              vpcCidrBlock: '10.0.0.0/16',
            },
            moduleId: 'region',
            type: AwsMultiAzRegionModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
     [
       "- @octo/vpc=vpc-043f876d",
       "- @octo/internet-gateway=internet-gateway-ed64b666",
     ]
    `);

    const isResourceStateEqual = await testModuleContainer.isResourceStateEqual();
    expect(isResourceStateEqual).toBe(true);
  });

  it('should CUD tags', async () => {
    testModuleContainer.registerTags([{ scope: {}, tags: { tag1: 'value1' } }]);
    await setup(testModuleContainer);
    await testModuleContainer
      .runModules<AwsMultiAzRegionModule>(
        {
          inputs: {
            account: stub('${{testModule.model.account}}'),
            name: 'test-region',
            regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
            vpcCidrBlock: '10.0.0.0/16',
          },
          moduleId: 'region',
          type: AwsMultiAzRegionModule,
        },
        { terraformTarget: 'skip' },
      )
      .next();

    testModuleContainer.registerTags([{ scope: {}, tags: { tag1: 'value1_1', tag2: 'value2' } }]);
    await setup(testModuleContainer);
    const updateTags = (
      await testModuleContainer
        .runModules<AwsMultiAzRegionModule>(
          {
            inputs: {
              account: stub('${{testModule.model.account}}'),
              name: 'test-region',
              regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
              vpcCidrBlock: '10.0.0.0/16',
            },
            moduleId: 'region',
            type: AwsMultiAzRegionModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(updateTags.hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(updateTags.resourceDiffs)).toMatchInlineSnapshot(`
     [
       "* @octo/vpc=vpc-043f876d",
       "* @octo/internet-gateway=internet-gateway-ed64b666",
     ]
    `);

    await setup(testModuleContainer);
    const deleteTags = (
      await testModuleContainer
        .runModules<AwsMultiAzRegionModule>(
          {
            inputs: {
              account: stub('${{testModule.model.account}}'),
              name: 'test-region',
              regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
              vpcCidrBlock: '10.0.0.0/16',
            },
            moduleId: 'region',
            type: AwsMultiAzRegionModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(deleteTags.hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(deleteTags.resourceDiffs)).toMatchInlineSnapshot(`
     [
       "* @octo/vpc=vpc-043f876d",
       "* @octo/internet-gateway=internet-gateway-ed64b666",
     ]
    `);
  });

  describe('input changes', () => {
    it('should handle name change', async () => {
      await setup(testModuleContainer);
      await testModuleContainer
        .runModules<AwsMultiAzRegionModule>(
          {
            inputs: {
              account: stub('${{testModule.model.account}}'),
              name: 'test-region',
              regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
              vpcCidrBlock: '10.0.0.0/16',
            },
            moduleId: 'region',
            type: AwsMultiAzRegionModule,
          },
          { terraformTarget: 'skip' },
        )
        .next();

      await setup(testModuleContainer);
      const { hclDiff, resourceDiffs } = (
        await testModuleContainer
          .runModules<AwsMultiAzRegionModule>(
            {
              inputs: {
                account: stub('${{testModule.model.account}}'),
                name: 'changed-region',
                regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
                vpcCidrBlock: '10.0.0.0/16',
              },
              moduleId: 'region',
              type: AwsMultiAzRegionModule,
            },
            { terraformTarget: 'skip' },
          )
          .next()
      ).value!;
      expect(hclDiff).toMatchSnapshot();
      expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
       [
         "- @octo/vpc=vpc-043f876d",
         "- @octo/internet-gateway=internet-gateway-ed64b666",
         "+ @octo/vpc=vpc-79acfc86",
         "+ @octo/internet-gateway=internet-gateway-837721ce",
       ]
      `);
    });

    it('should handle regionId change', async () => {
      await setup(testModuleContainer);
      await testModuleContainer
        .runModules<AwsMultiAzRegionModule>(
          {
            inputs: {
              account: stub('${{testModule.model.account}}'),
              name: 'test-region',
              regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
              vpcCidrBlock: '10.0.0.0/16',
            },
            moduleId: 'region',
            type: AwsMultiAzRegionModule,
          },
          { terraformTarget: 'skip' },
        )
        .next();

      await setup(testModuleContainer);
      // regionIds change only the availability zones (region stays us-east-1), which is VPC metadata
      // not rendered into the aws_vpc block → no VPC diff; the change ripples a parent-update to igw.
      const { resourceDiffs } = (
        await testModuleContainer
          .runModules<AwsMultiAzRegionModule>(
            {
              inputs: {
                account: stub('${{testModule.model.account}}'),
                name: 'test-region',
                regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1B, AwsMultiAzRegionId.AWS_US_EAST_1C],
                vpcCidrBlock: '10.0.0.0/16',
              },
              moduleId: 'region',
              type: AwsMultiAzRegionModule,
            },
            { terraformTarget: 'skip' },
          )
          .next()
      ).value!;
      expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
       [
         "* @octo/internet-gateway=internet-gateway-ed64b666",
       ]
      `);
    });

    it('should handle vpcCidrBlock change', async () => {
      await setup(testModuleContainer);
      await testModuleContainer
        .runModules<AwsMultiAzRegionModule>(
          {
            inputs: {
              account: stub('${{testModule.model.account}}'),
              name: 'test-region',
              regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
              vpcCidrBlock: '10.0.0.0/16',
            },
            moduleId: 'region',
            type: AwsMultiAzRegionModule,
          },
          { terraformTarget: 'skip' },
        )
        .next();

      await setup(testModuleContainer);
      // cidr_block is force-new on aws_vpc → octo emits a REPLACE on the vpc.
      const { resourceDiffs } = (
        await testModuleContainer
          .runModules<AwsMultiAzRegionModule>(
            {
              inputs: {
                account: stub('${{testModule.model.account}}'),
                name: 'test-region',
                regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
                vpcCidrBlock: '10.0.0.0/24',
              },
              moduleId: 'region',
              type: AwsMultiAzRegionModule,
            },
            { terraformTarget: 'skip' },
          )
          .next()
      ).value!;
      expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
       [
         "^ @octo/vpc=vpc-043f876d",
         "* @octo/internet-gateway=internet-gateway-ed64b666",
       ]
      `);
    });
  });

  it('should handle moduleId change', async () => {
    await setup(testModuleContainer);
    await testModuleContainer
      .runModules<AwsMultiAzRegionModule>(
        {
          inputs: {
            account: stub('${{testModule.model.account}}'),
            name: 'test-region',
            regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
            vpcCidrBlock: '10.0.0.0/16',
          },
          moduleId: 'region-1',
          type: AwsMultiAzRegionModule,
        },
        { terraformTarget: 'skip' },
      )
      .next();

    await setup(testModuleContainer);
    const { hclDiff, resourceDiffs } = (
      await testModuleContainer
        .runModules<AwsMultiAzRegionModule>(
          {
            inputs: {
              account: stub('${{testModule.model.account}}'),
              name: 'test-region',
              regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
              vpcCidrBlock: '10.0.0.0/16',
            },
            moduleId: 'region-2',
            type: AwsMultiAzRegionModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`[]`);
  });

  describe('validation', () => {
    it('should validate minimum regionIds', async () => {
      await setup(testModuleContainer);
      await expect(
        testModuleContainer
          .runModules<AwsMultiAzRegionModule>(
            {
              inputs: {
                account: stub('${{testModule.model.account}}'),
                name: 'test-region',
                regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A],
                vpcCidrBlock: '10.0.0.0/16',
              },
              moduleId: 'region',
              type: AwsMultiAzRegionModule,
            },
            { terraformTarget: 'skip' },
          )
          .next(),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`"At least 2 regionIds are required!"`);
    });

    it('should validate duplicate region name', async () => {
      await setup(testModuleContainer);
      await expect(
        testModuleContainer
          .runModules<AwsMultiAzRegionModule>(
            [
              {
                inputs: {
                  account: stub('${{testModule.model.account}}'),
                  name: 'test-region',
                  regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
                  vpcCidrBlock: '10.0.0.0/16',
                },
                moduleId: 'region1',
                type: AwsMultiAzRegionModule,
              },
              {
                inputs: {
                  account: stub('${{testModule.model.account}}'),
                  name: 'test-region',
                  regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
                  vpcCidrBlock: '192.168.0.0/24',
                },
                moduleId: 'region2',
                type: AwsMultiAzRegionModule,
              },
            ],
            { terraformTarget: 'skip' },
          )
          .next(),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`"Region already exists!"`);
    });

    it('should validate overlapping CIDR blocks', async () => {
      await setup(testModuleContainer);
      await expect(
        testModuleContainer
          .runModules<AwsMultiAzRegionModule>(
            [
              {
                inputs: {
                  account: stub('${{testModule.model.account}}'),
                  name: 'test-region-1',
                  regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
                  vpcCidrBlock: '10.0.0.0/16',
                },
                moduleId: 'region1',
                type: AwsMultiAzRegionModule,
              },
              {
                inputs: {
                  account: stub('${{testModule.model.account}}'),
                  name: 'test-region-2',
                  regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
                  vpcCidrBlock: '10.0.0.0/16',
                },
                moduleId: 'region2',
                type: AwsMultiAzRegionModule,
              },
            ],
            { terraformTarget: 'skip' },
          )
          .next(),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`"Overlapping VPC cidr blocks are not allowed!"`);
    });

    it('should validate invalid VPC cidr block', async () => {
      await setup(testModuleContainer);
      await expect(
        testModuleContainer
          .runModules<AwsMultiAzRegionModule>(
            {
              inputs: {
                account: stub('${{testModule.model.account}}'),
                name: 'test-region',
                regionIds: [AwsMultiAzRegionId.AWS_US_EAST_1A, AwsMultiAzRegionId.AWS_US_EAST_1B],
                vpcCidrBlock: '10.0.0.0/8',
              },
              moduleId: 'region',
              type: AwsMultiAzRegionModule,
            },
            { terraformTarget: 'skip' },
          )
          .next(),
      ).rejects.toThrowErrorMatchingInlineSnapshot(
        `"Invalid VPC cidr block "10.0.0.0/8"! AWS requires a valid IpV4 cidr between /16 and /28."`,
      );
    });
  });
});
