import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { KnowledgeIndex } from './knowledge-index.js';

/**
 * Questions an agent asks, each with the addresses that answer it.
 */
const ANSWERED: [string, RegExp][] = [
  ['delete a resource with allowDestroy', /^\/docs\/using-octo\/destroying-infrastructure/],
  ['what does REPLACE mean in a validate report', /^\/docs\/using-octo\/reading-a-validate-report/],
  ['bucket name input of the s3 storage module', /AwsS3StorageServiceModuleSchema(#bucketName)?$/],
  [
    'cloudfront function timeout',
    /^\/sdk\/octo-aws-cdk\/class\/AwsCloudFrontServiceModule$|zero-cost-api-on-lambda#limits$/,
  ],
  ['apply failed halfway how to recover', /^\/docs\/using-octo\/recovering-a-failed-run/],
  ['lock is held by another run', /troubleshooting#while-taking-the-lock$|cli#lock$|AppLockError$/],
  ['read the region of another module', /^\/docs\/fundamentals\/anchors/],
  ['AppLockError', /^\/sdk\/octo\/class\/AppLockError$/],
  ['Account "123456789012" credentials have ended! Sign in again.', /^error:@quadnix\/octo\/src\/main\.ts$/],
  ['share state with my team remote state', /^\/docs\/techniques\/state-providers/],
  ['tag every resource with an owner', /^\/docs\/using-octo\/tagging-resources/],
  ['upgrade octo to a new version', /^\/docs\/reference\/changelog/],
  ['lambda reserved concurrency', /AwsLambdaExecutionModuleSchema#reservedConcurrency$/],
  ['deploy from github actions', /^\/docs\/techniques\/github-actions-pipeline/],
  ['dynamodb table replicated across regions', /AwsDynamoDBGlobalServiceModule/],
  ['build on top of another app', /^\/docs\/using-octo\/building-on-other-apps/],
  ['what files does an octo project have', /^\/docs\/getting-started\/project-structure/],
  ['install terraform and terragrunt', /^\/docs\/getting-started\/installation/],
];

/**
 * Questions the docs answer in other words than the agent's; each passes once the right chunk gains keywords.
 */
const UNANSWERED: [string, RegExp][] = [
  ['how do I translate a schema after an upgrade', /^\/docs\/techniques\/schema#when-a-shape-has-to-change$/],
  ['how to write my own module', /^\/docs\/building-modules\/create-a-module/],
  ['run code when a commit happens', /^\/docs\/techniques\/hooks/],
  [
    'write a custom terraform resource',
    /^\/docs\/building-modules\/create-a-terraform-resource|cli#create-terraform-resource$/,
  ],
];

describe('KnowledgeIndex UT', () => {
  const path = fileURLToPath(new URL('../../dist/docs/knowledge.json', import.meta.url));
  let index: KnowledgeIndex;

  beforeAll(() => {
    if (!existsSync(path)) {
      throw new Error(`Build @quadnix/octo-mcp first, "${path}" is missing!`);
    }
    index = KnowledgeIndex.fromFile(path);
  });

  describe('search() over the shipped docs', () => {
    it.each(ANSWERED)('should answer "%s" within the first three hits', (query, answer) => {
      const addresses = index.search(query, 3).map(({ address }) => address);

      expect(addresses.some((address) => answer.test(address))).toBe(true);
    });

    it.failing.each(UNANSWERED)('should answer "%s" within the first three hits', (query, answer) => {
      const addresses = index.search(query, 3).map(({ address }) => address);

      expect(addresses.some((address) => answer.test(address))).toBe(true);
    });
  });
});
