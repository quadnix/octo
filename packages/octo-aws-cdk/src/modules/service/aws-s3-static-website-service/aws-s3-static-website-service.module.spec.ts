import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { TestContainer, TestModuleContainer, stub } from '@quadnix/octo';
import type { AwsServerlessRegionAnchorSchema } from '../../../anchors/aws-region/aws-serverless-region.anchor.schema.js';
import { AwsS3StaticWebsiteServiceModule } from './index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const resourcesPath = join(__dirname, '../../../../test/fixtures/website');
const websiteSourcePath = join(resourcesPath, 's3-static-website');

async function setup(testModuleContainer: TestModuleContainer, awsRegionId = 'us-east-1'): Promise<void> {
  const {
    region: [region],
  } = await testModuleContainer.createTestModels('testModule', {
    account: ['aws,123'],
    app: ['test-app'],
    region: ['region'],
  });

  region.addAnchor(
    testModuleContainer.createTestAnchor<AwsServerlessRegionAnchorSchema>(
      'AwsServerlessRegionAnchor',
      { awsRegionId, regionId: 'region', serverless: true },
      region,
    ),
  );
}

describe('AwsS3StaticWebsiteServiceModule UT', () => {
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
    const runModulesGenerator = testModuleContainer.runModules<AwsS3StaticWebsiteServiceModule>(
      {
        inputs: {
          bucketName: 'test-bucket',
          directoryPath: websiteSourcePath,
          region: stub('${{testModule.model.region}}'),
        },
        moduleId: 'service',
        type: AwsS3StaticWebsiteServiceModule,
      },
      { filterByModuleIds: ['service'], terraformTarget: 'skip' },
    );

    const { hclRender, modelTransaction, resourceDiffs } = (await runModulesGenerator.next()).value!;
    expect(hclRender).toMatchInlineSnapshot(`
     "# service/main.tf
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

     resource "aws_s3_bucket" "bucket-test-bucket-51fb32_website_bucket" {
       provider = aws._123-us-east-1
       bucket = "test-bucket"
     }

     resource "aws_s3_bucket_website_configuration" "bucket-test-bucket-51fb32_website_bucket_config" {
       provider = aws._123-us-east-1
       bucket = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.id
       error_document {
         key = "error.html"
       }
       index_document {
         suffix = "index.html"
       }

       depends_on = [aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket]
     }

     resource "aws_s3_bucket_public_access_block" "bucket-test-bucket-51fb32_website_bucket_public_access" {
       provider = aws._123-us-east-1
       block_public_acls = false
       block_public_policy = false
       bucket = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.id
       ignore_public_acls = false
       restrict_public_buckets = false

       depends_on = [aws_s3_bucket_website_configuration.bucket-test-bucket-51fb32_website_bucket_config]
     }

     resource "aws_s3_bucket_policy" "bucket-test-bucket-51fb32_website_bucket_policy" {
       provider = aws._123-us-east-1
       bucket = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.id
       policy = jsonencode({
         Statement = [{
             Action = ["s3:GetObject"]
             Effect = "Allow"
             Principal = "*"
             Resource = ["\${aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.arn}/*"]
             Sid = "PublicReadGetObject"
           }]
         Version = "2012-10-17"
       })

       depends_on = [aws_s3_bucket_public_access_block.bucket-test-bucket-51fb32_website_bucket_public_access]
     }

     resource "aws_s3_object" "bucket-test-bucket-51fb32_file_errorhtml" {
       provider = aws._123-us-east-1
       bucket = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.id
       content_type = "text/html"
       etag = filemd5("\${var.OCTO_PROJECT_ROOT}/test/fixtures/website/s3-static-website/error.html")
       key = "error.html"
       source = "\${var.OCTO_PROJECT_ROOT}/test/fixtures/website/s3-static-website/error.html"
     }

     resource "aws_s3_object" "bucket-test-bucket-51fb32_file_indexhtml" {
       provider = aws._123-us-east-1
       bucket = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.id
       content_type = "text/html"
       etag = filemd5("\${var.OCTO_PROJECT_ROOT}/test/fixtures/website/s3-static-website/index.html")
       key = "index.html"
       source = "\${var.OCTO_PROJECT_ROOT}/test/fixtures/website/s3-static-website/index.html"
     }

     resource "aws_s3_object" "bucket-test-bucket-51fb32_file_page1html" {
       provider = aws._123-us-east-1
       bucket = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.id
       content_type = "text/html"
       etag = filemd5("\${var.OCTO_PROJECT_ROOT}/test/fixtures/website/s3-static-website/page-1.html")
       key = "page-1.html"
       source = "\${var.OCTO_PROJECT_ROOT}/test/fixtures/website/s3-static-website/page-1.html"
     }

     # service/outputs.tf
     output "bucket-test-bucket-51fb32-Arn" {
       value = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.arn
     }

     output "bucket-test-bucket-51fb32-awsRegionId" {
       value = "us-east-1"
     }

     output "bucket-test-bucket-51fb32-RegionalDomainName" {
       value = aws_s3_bucket.bucket-test-bucket-51fb32_website_bucket.bucket_regional_domain_name
     }

     # service/terragrunt.hcl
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

     # service/variables.tf
     variable "OCTO_PROJECT_ROOT" {
       type = string
     }"
    `);
    expect(testModuleContainer.mapTransactionActions(modelTransaction)).toMatchInlineSnapshot(`
     [
       [
         "AddAwsS3StaticWebsiteServiceModelAction",
       ],
       [
         "UpdateAwsS3StaticWebsiteServiceSourcePathsModelAction",
       ],
     ]
    `);
    expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
     [
       "+ @octo/s3-website=bucket-test-bucket-51fb32",
       "* @octo/s3-website=bucket-test-bucket-51fb32",
     ]
    `);
  });

  it('should CUD', async () => {
    await setup(testModuleContainer);
    const { resourceDiffs: resourceDiffsCreate } = (
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(testModuleContainer.digestDiffs(resourceDiffsCreate)).toMatchInlineSnapshot(`
     [
       "+ @octo/s3-website=bucket-test-bucket-51fb32",
       "* @octo/s3-website=bucket-test-bucket-51fb32",
     ]
    `);

    await setup(testModuleContainer);
    const updateNoChange = (
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(updateNoChange.hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(updateNoChange.resourceDiffs)).toMatchInlineSnapshot(`[]`);

    await setup(testModuleContainer);
    const deleteResult = (
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            hidden: true,
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(deleteResult.hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(deleteResult.resourceDiffs)).toMatchInlineSnapshot(`
     [
       "- @octo/s3-website=bucket-test-bucket-51fb32",
     ]
    `);

    const isResourceStateEqual = await testModuleContainer.isResourceStateEqual();
    expect(isResourceStateEqual).toBe(true);
  });

  it('should CUD tags', async () => {
    testModuleContainer.registerTags([{ scope: {}, tags: { tag1: 'value1' } }]);
    await setup(testModuleContainer);
    const { resourceDiffs: resourceDiffsCreate } = (
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(testModuleContainer.digestDiffs(resourceDiffsCreate)).toMatchInlineSnapshot(`
     [
       "+ @octo/s3-website=bucket-test-bucket-51fb32",
       "* @octo/s3-website=bucket-test-bucket-51fb32",
     ]
    `);

    testModuleContainer.registerTags([{ scope: {}, tags: { tag1: 'value1_1', tag2: 'value2' } }]);
    await setup(testModuleContainer);
    const updateTags = (
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(updateTags.hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(updateTags.resourceDiffs)).toMatchInlineSnapshot(`
     [
       "* @octo/s3-website=bucket-test-bucket-51fb32",
     ]
    `);

    await setup(testModuleContainer);
    const deleteTags = (
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(deleteTags.hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(deleteTags.resourceDiffs)).toMatchInlineSnapshot(`
     [
       "* @octo/s3-website=bucket-test-bucket-51fb32",
     ]
    `);
  });

  describe('input changes', () => {
    it('should handle region change', async () => {
      await setup(testModuleContainer);
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next();

      testModuleContainer.registerTerraformProvider('aws', '123', 'us-west-2');
      await setup(testModuleContainer, 'us-west-2');
      // awsRegionId selects the provider; Bucket is force-new on aws_s3_bucket → octo emits a REPLACE.
      const { resourceDiffs } = (
        await testModuleContainer
          .runModules<AwsS3StaticWebsiteServiceModule>(
            {
              inputs: {
                bucketName: 'test-bucket',
                directoryPath: websiteSourcePath,
                region: stub('${{testModule.model.region}}'),
              },
              moduleId: 'service',
              type: AwsS3StaticWebsiteServiceModule,
            },
            { terraformTarget: 'skip' },
          )
          .next()
      ).value!;
      expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
       [
         "^ @octo/s3-website=bucket-test-bucket-51fb32",
       ]
      `);
    });

    it('should handle bucketName change', async () => {
      await setup(testModuleContainer);
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next();

      await setup(testModuleContainer);
      const { hclDiff, resourceDiffs } = (
        await testModuleContainer
          .runModules<AwsS3StaticWebsiteServiceModule>(
            {
              inputs: {
                bucketName: 'changed-bucket',
                directoryPath: websiteSourcePath,
                region: stub('${{testModule.model.region}}'),
              },
              moduleId: 'service',
              type: AwsS3StaticWebsiteServiceModule,
            },
            { terraformTarget: 'skip' },
          )
          .next()
      ).value!;
      expect(hclDiff).toMatchSnapshot();
      expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
       [
         "- @octo/s3-website=bucket-test-bucket-51fb32",
         "+ @octo/s3-website=bucket-changed-bucket-51fb32",
         "* @octo/s3-website=bucket-changed-bucket-51fb32",
       ]
      `);
    });

    it('should handle directoryPath change', async () => {
      await setup(testModuleContainer);
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next();

      await setup(testModuleContainer);
      const { hclDiff, resourceDiffs } = (
        await testModuleContainer
          .runModules<AwsS3StaticWebsiteServiceModule>(
            {
              inputs: {
                bucketName: 'test-bucket',
                directoryPath: websiteSourcePath + '/index.html',
                region: stub('${{testModule.model.region}}'),
              },
              moduleId: 'service',
              type: AwsS3StaticWebsiteServiceModule,
            },
            { terraformTarget: 'skip' },
          )
          .next()
      ).value!;
      expect(hclDiff).toMatchSnapshot();
      expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`
       [
         "* @octo/s3-website=bucket-test-bucket-51fb32",
       ]
      `);
    });
  });

  it('should handle moduleId change', async () => {
    await setup(testModuleContainer);
    await testModuleContainer
      .runModules<AwsS3StaticWebsiteServiceModule>(
        {
          inputs: {
            bucketName: 'test-bucket',
            directoryPath: websiteSourcePath,
            region: stub('${{testModule.model.region}}'),
          },
          moduleId: 'service-1',
          type: AwsS3StaticWebsiteServiceModule,
        },
        { terraformTarget: 'skip' },
      )
      .next();

    await setup(testModuleContainer);
    const { hclDiff, resourceDiffs } = (
      await testModuleContainer
        .runModules<AwsS3StaticWebsiteServiceModule>(
          {
            inputs: {
              bucketName: 'test-bucket',
              directoryPath: websiteSourcePath,
              region: stub('${{testModule.model.region}}'),
            },
            moduleId: 'service-2',
            type: AwsS3StaticWebsiteServiceModule,
          },
          { terraformTarget: 'skip' },
        )
        .next()
    ).value!;
    expect(hclDiff).toMatchSnapshot();
    expect(testModuleContainer.digestDiffs(resourceDiffs)).toMatchInlineSnapshot(`[]`);
  });

  describe('validation', () => {
    it('should validate bucketName is not empty', async () => {
      await setup(testModuleContainer);
      await expect(
        testModuleContainer
          .runModules<AwsS3StaticWebsiteServiceModule>(
            {
              inputs: {
                bucketName: '',
                directoryPath: websiteSourcePath,
                region: stub('${{testModule.model.region}}'),
              },
              moduleId: 'service',
              type: AwsS3StaticWebsiteServiceModule,
            },
            { terraformTarget: 'skip' },
          )
          .next(),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`"Property "bucketName" in schema could not be validated!"`);
    });

    it('should validate directoryPath is not empty', async () => {
      await setup(testModuleContainer);
      await expect(
        testModuleContainer
          .runModules<AwsS3StaticWebsiteServiceModule>(
            {
              inputs: {
                bucketName: 'test-bucket',
                directoryPath: '',
                region: stub('${{testModule.model.region}}'),
              },
              moduleId: 'service',
              type: AwsS3StaticWebsiteServiceModule,
            },
            { terraformTarget: 'skip' },
          )
          .next(),
      ).rejects.toThrowErrorMatchingInlineSnapshot(`"Property "directoryPath" in schema could not be validated!"`);
    });
  });
});
