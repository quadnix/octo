import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HclUtility, TestContainer, TestModuleContainer, stub } from '@quadnix/octo';
import type { AwsServerlessRegionAnchorSchema } from '../../../../src/anchors/aws-region/aws-serverless-region.anchor.schema.js';
import { AwsS3StaticWebsiteServiceModule } from '../../../../src/modules/service/aws-s3-static-website-service/index.js';
import { config } from '../../../test.config.js';

const { AWS_ACCOUNT_ID, AWS_REGION_ID } = config;

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_OUTPUT_DIR = join(__dirname, 'generated', 'public');
const websiteSourcePath = join(__dirname, '../../../../test/fixtures/website', 's3-static-website');

async function setup(testModuleContainer: TestModuleContainer): Promise<void> {
  const {
    region: [region],
  } = await testModuleContainer.createTestModels('testModule', {
    account: [`aws,${AWS_ACCOUNT_ID}`],
    app: ['test-app'],
    region: ['region'],
  });

  region.addAnchor(
    testModuleContainer.createTestAnchor<AwsServerlessRegionAnchorSchema>(
      'AwsServerlessRegionAnchor',
      { awsRegionId: AWS_REGION_ID, regionId: 'region', serverless: true },
      region,
    ),
  );
}

describe('AwsS3StaticWebsiteServiceModule E2E', () => {
  let testModuleContainer: TestModuleContainer;

  beforeEach(async () => {
    const container = await TestContainer.create({ mocks: [] }, { factoryTimeoutInMs: 500 });

    testModuleContainer = new TestModuleContainer(container);
    await testModuleContainer.initialize();

    testModuleContainer.registerTerraformConfig({
      providers: { aws: { minVersion: '5.49', source: 'hashicorp/aws' } },
    });
    testModuleContainer.registerTerraformProvider('aws', AWS_ACCOUNT_ID, AWS_REGION_ID);
  });

  afterEach(async () => {
    await testModuleContainer.reset();
    await TestContainer.reset();
  });

  it('should generate terragrunt that validates and plans against AWS', async () => {
    await setup(testModuleContainer);
    const { hclRender } = (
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
          { outputDir: PUBLIC_OUTPUT_DIR, terraformTarget: 'plan' },
        )
        .next()
    ).value!;

    expect(Object.keys(HclUtility.parse(hclRender).resource)).toMatchInlineSnapshot(`
     [
       "aws_s3_bucket.bucket-test-bucket-238572_website_bucket",
       "aws_s3_bucket_website_configuration.bucket-test-bucket-238572_website_bucket_config",
       "aws_s3_bucket_public_access_block.bucket-test-bucket-238572_website_bucket_public_access",
       "aws_s3_bucket_policy.bucket-test-bucket-238572_website_bucket_policy",
       "aws_s3_object.bucket-test-bucket-238572_file_errorhtml",
       "aws_s3_object.bucket-test-bucket-238572_file_indexhtml",
       "aws_s3_object.bucket-test-bucket-238572_file_page1html",
     ]
    `);
  }, 300_000);
});
