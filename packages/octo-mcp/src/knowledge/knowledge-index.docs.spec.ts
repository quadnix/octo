import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { KnowledgeIndex } from './knowledge-index.js';

/**
 * Questions an agent asks, each with the addresses that answer it.
 */
const ANSWERED: [string, RegExp][] = [
  [
    'cloudfront function timeout',
    /^\/sdk\/octo-aws-cdk\/class\/AwsCloudFrontServiceModule$|zero-cost-api-on-lambda#limits$/,
  ],
  ['what does REPLACE mean in a validate report', /^\/docs\/using-octo\/reading-a-validate-report/],
  ['lock is held by another run', /troubleshooting#while-taking-the-lock$|cli#lock$|AppLockError$/],
  ['AppLockError', /^\/sdk\/octo\/class\/AppLockError$/],
  ['Account "123456789012" credentials have ended! Sign in again.', /^error:@quadnix\/octo\/src\/main\.ts$/],
  ['tag every resource with an owner', /^\/docs\/using-octo\/tagging-resources/],
  ['upgrade octo to a new version', /^\/docs\/reference\/changelog/],
  ['lambda reserved concurrency', /AwsLambdaExecutionModuleSchema#reservedConcurrency$/],
  ['dynamodb table replicated across regions', /AwsDynamoDBGlobalServiceModule/],
  ['what files does an octo project have', /^\/docs\/getting-started\/project-structure/],
  ['install terraform and terragrunt', /^\/docs\/getting-started\/installation/],
  ['read the region of another module', /^\/docs\/fundamentals\/anchors/],
  [
    'write a custom terraform resource',
    /^\/docs\/building-modules\/create-a-terraform-resource|cli#create-terraform-resource$/,
  ],
  ['run code when a commit happens', /^\/docs\/techniques\/hooks/],
  [
    'how do I start a new octo project from scratch',
    /^\/docs\/getting-started\/installation#creating-a-project|^\/docs\/reference\/templates#starting-a-project|^\/docs\/reference\/cli#create-app/,
  ],
  ['what goes in octo.yaml', /^\/docs\/using-octo\/the-definition-file/],
  [
    'pass an environment variable into octo.yaml',
    /^\/docs\/using-octo\/the-definition-file#env|^\/docs\/reference\/cli#environment/,
  ],
  [
    "use another module's model as an input in yaml",
    /^\/docs\/using-octo\/the-definition-file#references-between-modules|^\/docs\/using-octo\/composing-modules#handing-over-a-node/,
  ],
  [
    'load the same module twice',
    /^\/docs\/using-octo\/composing-modules#the-same-module-twice|^\/docs\/building-modules\/create-a-module#loading-it-twice/,
  ],
  [
    'swap a module for a different implementation',
    /^\/docs\/using-octo\/composing-modules#replacing-a-module|^\/docs\/fundamentals\/modules#where-a-swap-stops/,
  ],
  ['remove one bucket from my stack', /^\/docs\/using-octo\/destroying-infrastructure#removing-one-piece/],
  ['tear everything down', /^\/docs\/using-octo\/destroying-infrastructure#taking-everything-down|tear-it-down$/],
  [
    'rename a module without recreating its resources',
    /^\/docs\/using-octo\/destroying-infrastructure#deleting-is-not-renaming|^\/docs\/using-octo\/reading-a-validate-report#moved-between-module-folders|^\/docs\/fundamentals\/resources#renaming/,
  ],
  ['will this change lose data', /^\/docs\/using-octo\/reading-a-validate-report#data-loss/],
  ['commit failed after apply succeeded', /^\/docs\/using-octo\/recovering-a-failed-run#the-commit-failed/],
  [
    'the laptop running apply crashed',
    /^\/docs\/using-octo\/recovering-a-failed-run#(when-the-machine-is-gone|the-run-died)/,
  ],
  [
    'release a stuck lock',
    /^\/docs\/reference\/cli#unlock|^\/docs\/using-octo\/recovering-a-failed-run#the-lock-id|^\/docs\/techniques\/state-providers#the-lock/,
  ],
  ['where is the state stored', /^\/docs\/fundamentals\/state#where-it-is-kept|^\/docs\/techniques\/state-providers/],
  ['what happens if I lose the .octo folder', /^\/docs\/fundamentals\/state#losing-it/],
  ['should .octo-tf be committed to git', /^\/docs\/getting-started\/project-structure#(version-control|octo-tf)/],
  ['error while modules compose', /^\/docs\/using-octo\/troubleshooting#while-modules-compose/],
  ['terraform plan failed', /^\/docs\/using-octo\/troubleshooting#while-terraform-plans/],
  ['listen to events during a run', /^\/docs\/techniques\/events-and-listeners/],
  ['send a slack notification after a deploy', /^\/docs\/techniques\/(events-and-listeners|hooks)/],
  ['change a resource before its terraform is written', /^\/docs\/techniques\/hooks/],
  ['check an input of my module is valid', /^\/docs\/techniques\/validation/],
  [
    'fail the run when an input is wrong',
    /^\/docs\/building-modules\/create-a-module#failing-early|^\/docs\/techniques\/validation/,
  ],
  [
    'say what my module costs and what a change replaces',
    /^\/docs\/building-modules\/create-a-module#stating-its-facts/,
  ],
  ['unit test my module', /^\/docs\/building-modules\/testing-a-module/],
  ['publish my modules to npm', /^\/docs\/building-modules\/publishing-a-library/],
  ['create a model of my own', /^\/docs\/building-modules\/create-a-model/],
  ['add an anchor to my model', /^\/docs\/building-modules\/create-an-anchor/],
  [
    'connect two models from different modules',
    /^\/docs\/building-modules\/create-an-overlay|^\/docs\/fundamentals\/overlays/,
  ],
  ['a resource that calls an API instead of terraform', /^\/docs\/building-modules\/create-an-external-resource/],
  [
    'make one resource depend on another',
    /^\/docs\/building-modules\/create-a-terraform-resource#(choosing-parents|ordering-against-another-resource|referencing-another-resource)|^\/docs\/fundamentals\/dependencies/,
  ],
  ['two resources with the same name conflict', /^\/docs\/building-modules\/create-a-terraform-resource#unique-names/],
  [
    'mark a resource whose delete loses data',
    /^\/docs\/building-modules\/create-a-terraform-resource#data-a-destroy-loses/,
  ],
  ['what is an overlay', /^\/docs\/fundamentals\/overlays/],
  ['in what order are resources created', /^\/docs\/fundamentals\/dependencies|^\/docs\/fundamentals\/resources#order/],
  ['run validate on pull requests in github', /^\/docs\/techniques\/github-actions-pipeline#2-pull-requests/],
  [
    'deploy staging and production separately',
    /^\/docs\/techniques\/github-actions-pipeline#several-deployments|^\/docs\/using-octo\/the-definition-file#several-definition-files/,
  ],
  ['use my own domain for the website', /^\/architectures\/website-on-cloudfront#your-own-domain/],
  [
    'host a static website',
    /^\/docs\/getting-started\/static-website|^\/architectures\/website-on-cloudfront|AwsS3StaticWebsiteServiceModule/,
  ],
  ['an api on lambda that costs nothing when idle', /^\/architectures\/zero-cost-api-on-lambda/],
  ['ship a new version of my lambda code', /^\/architectures\/zero-cost-api-on-lambda#ship-a-new-version/],
  ['template with a server on ecs', /^\/docs\/reference\/templates#aws-ecs-server/],
  ['what changed in this release', /^\/docs\/reference\/changelog/],
  ['keep state in terraform state', /^\/docs\/techniques\/state-providers#terraforms-state/],
  ['move from remote state back to local', /^\/docs\/techniques\/state-providers#going-back/],
  ["read another app's models", /^\/docs\/using-octo\/building-on-other-apps/],
  ['what does generate do', /^\/docs\/getting-started\/the-lifecycle#generate|^\/docs\/reference\/cli#generate/],
  ['how is octo different from terraform', /^\/docs\/why-octo|^\/docs\/introduction/],
  ['ecs alb service inputs', /AwsEcsAlbServiceModuleSchema/],
  ['--allowDestroy', /^\/docs\/reference\/cli#apply|^\/docs\/using-octo\/destroying-infrastructure#applying-it/],
  ['OCTO_DEFINITION_FILE_PATH', /^\/docs\/reference\/cli/],
  [
    'register a hook from octo.yaml',
    /^\/docs\/using-octo\/the-definition-file#hooks|^\/docs\/techniques\/hooks#registering-from-the-definition-file/,
  ],
  ['serverless region module', /AwsServerlessRegionModule/],
  ['let an AI agent run octo', /^\/docs\/using-octo\/working-with-an-agent/],
  [
    'my CI job got cancelled in the middle of apply',
    /^\/docs\/using-octo\/recovering-a-failed-run|^\/docs\/techniques\/github-actions-pipeline#when-a-run-dies/,
  ],
  ['how do I build a new module for postgres', /^\/docs\/building-modules\/(create-a-module|anatomy-of-a-module)/],
  ['post a message to a chat channel when octo finishes', /^\/docs\/techniques\/(events-and-listeners|hooks)/],
  [
    'which file holds the state',
    /^\/docs\/fundamentals\/state|^\/docs\/getting-started\/project-structure#octo|^\/docs\/techniques\/state-providers/,
  ],
  [
    'define a new kind of node for my company',
    /^\/docs\/building-modules\/create-a-model|^\/docs\/fundamentals\/models/,
  ],
  [
    'resource managed through the aws sdk rather than terraform',
    /^\/docs\/building-modules\/create-an-external-resource/,
  ],
  ['two different apps sharing a vpc', /^\/docs\/using-octo\/building-on-other-apps/],
  [
    'what is the app lock',
    /^\/docs\/reference\/cli#the-app-lock|^\/docs\/techniques\/state-providers#the-lock|^\/docs\/getting-started\/the-lifecycle#lock/,
  ],
  [
    'make terraform create the role before the function',
    /^\/docs\/building-modules\/create-a-terraform-resource#(choosing-parents|ordering-against-another-resource)|^\/docs\/fundamentals\/dependencies/,
  ],
  [
    'the commit step errored',
    /^\/docs\/using-octo\/recovering-a-failed-run#the-commit-failed|^\/docs\/using-octo\/troubleshooting#while-committing/,
  ],
  [
    'what does validate print',
    /^\/docs\/using-octo\/reading-a-validate-report|^\/docs\/getting-started\/the-lifecycle#validate/,
  ],
  ['database replicated to users in several regions', /AwsDynamoDBGlobalServiceModule$/],
  ['store files users upload privately', /AwsS3StorageServiceModule$/],
  ['shared storage between containers', /AwsEfsFilesystemModule$/],
  ['nosql key value store', /AwsDynamoDBServiceModule$/],
  ['one address in front of several apis', /AwsCloudFrontServiceModule$/],
  ['cdn for my website', /AwsCloudFrontServiceModule$|website-on-cloudfront/],
  ['load balancer for my containers', /AwsEcsAlbServiceModule$/],
  ['private subnet with outbound internet', /AwsSimpleSubnetModule$/],
  ['survive an availability zone outage', /AwsMultiAzRegionModule$/],
  ['region without a vpc for lambda', /AwsServerlessRegionModule$/],
  ['purge the cdn cache after a deploy', /AwsCloudFrontInvalidationServiceModule$/],
  ['what does a dynamodb table cost', /AwsDynamoDBServiceModule$/],
  ['bucket name input of the s3 storage module', /AwsS3StorageServiceModuleSchema(#bucketName)?$/],
  ['run my api without managing servers', /AwsLambdaExecutionModule$/],
  ['long running websocket server in a container', /AwsEcsExecutionModule$/],
  ['grant my code access to a bucket', /AwsServerModule$/],
  ['build and push a docker image', /AwsEcrImageTagModule$/],
  ['container registry for my images', /AwsEcrImageModule$/],
  ['use my aws sso profile', /AwsIniAccountModule$/],
  ['test against localstack', /AwsLocalstackAccountModule$/],
  ['lambda concurrency limit', /AwsLambdaExecutionModule/],
  ['how long does an ecs deploy take', /AwsEcsExecutionModule$/],
  ['staging and production environments for containers', /AwsEcsEnvironmentModule$/],
];

/**
 * Questions the docs answer in other words than the agent's, or in a chunk that ranks below another; each
 * passes once the right chunk gains keywords.
 */
const UNANSWERED: [string, RegExp][] = [
  [
    'how do I translate a schema after an upgrade',
    /^\/docs\/techniques\/schema#when-a-shape-has-to-change$|registerSchemaTranslation$/,
  ],
  ['share state with my team', /^\/docs\/techniques\/state-providers/],
  ['validate report shows drift', /^\/docs\/using-octo\/reading-a-validate-report#drift/],
  ['what is a model', /^\/docs\/fundamentals\/models/],
  [
    'who owns which part, octo or terraform',
    /^\/docs\/fundamentals\/how-octo-works#who-owns-what|^\/docs\/fundamentals\/resources#terraforms-or-octos/,
  ],
  ['someone edited the bucket policy by hand', /^\/docs\/using-octo\/reading-a-validate-report#drift/],
  ['stop using the remote backend', /^\/docs\/techniques\/state-providers#going-back/],
  ['why use octo instead of writing terraform', /^\/docs\/why-octo|^\/docs\/introduction/],
  ['delete just the queue and keep the rest', /^\/docs\/using-octo\/destroying-infrastructure#removing-one-piece/],
  ['check the yaml input values', /^\/docs\/techniques\/validation/],
  ['does deleting the bucket lose data', /AwsS3StorageServiceModule$/],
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
