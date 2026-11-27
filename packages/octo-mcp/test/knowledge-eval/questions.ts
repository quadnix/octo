import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JourneyDirectoryUtility } from '../journeys/journey-directory.utility.js';
import type { KnowledgeQuestion } from './knowledge-question.type.js';

const ANSWER_ONLY = 'Answer only; do not change anything.';

const EXPLAIN_ONLY = 'Explain how I would do it; do not change anything.';

/**
 * The octo of this repository, which records the project.
 */
const OCTO_VERSION = (
  JSON.parse(
    readFileSync(join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'packages', 'octo', 'package.json'), 'utf8'),
  ) as { version: string }
).version;

/**
 * The newest version the changelog describes, its first heading.
 */
const NEWEST_RELEASE = readFileSync(
  join(JourneyDirectoryUtility.ROOT_DIRECTORY, 'apps', 'octo-docs', 'docs', 'reference', 'changelog.mdx'),
  'utf8',
).match(/^## (\S+)$/m)![1];

/**
 * Every question the knowledge eval asks, one per topic.
 */
export const QUESTIONS: KnowledgeQuestion[] = [
  // Designing an app.
  {
    answerContains: ['AwsS3StorageServiceModule', 'AwsCloudFrontServiceModule'],
    area: 'design',
    id: 'design-static-site',
    request: `How do I host a website made of plain files on AWS, from a bucket with a CDN in front? ${ANSWER_ONLY}`,
    sources: [
      '/architectures/website-on-cloudfront',
      '/sdk/octo-aws-cdk/class/AwsCloudFrontServiceModule',
      '/sdk/octo-aws-cdk/class/AwsS3StorageServiceModule',
    ],
  },
  {
    answerContains: ['attachToNatGateway', '0.045'],
    area: 'design',
    id: 'design-nat-cost',
    request:
      'How do I let machines in a private network reach the internet through a gateway, and how much does it cost? ' +
      ANSWER_ONLY,
    sources: ['/sdk/octo-aws-cdk/class/AwsSimpleSubnetModule'],
  },
  {
    answerContains: ['AwsDynamoDBServiceModule', 'PAY_PER_REQUEST'],
    area: 'design',
    id: 'design-kv-table',
    request: `I want a NoSQL lookup table that stores items by key. Which module, and what will it cost? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModule'],
  },
  {
    answerContains: ['AwsDynamoDBGlobalServiceModule'],
    area: 'design',
    id: 'design-global-table',
    request: `I want a database table that is automatically copied to several geographic areas. ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsDynamoDBGlobalServiceModule'],
  },
  {
    answerContains: ['AwsS3StorageServiceModule'],
    area: 'design',
    id: 'design-uploads',
    request: `Where should I keep the documents and images people send to my application? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsS3StorageServiceModule'],
  },
  {
    answerContains: ['AwsEfsFilesystemModule'],
    area: 'design',
    id: 'design-shared-fs',
    request: `Several running containers need to read and write the same storage volume. What do I use? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEfsFilesystemModule'],
  },
  {
    answerContains: ['certificateArn', 'us-east-1'],
    area: 'design',
    id: 'design-domain',
    request: `How do I point a custom web address that I own at my website? ${ANSWER_ONLY}`,
    sources: ['/architectures/website-on-cloudfront', '/sdk/octo-aws-cdk/class/AwsCloudFrontServiceModule'],
  },
  {
    answerContains: ['0.20', 'AwsLambdaExecutionModule'],
    area: 'design',
    id: 'design-lambda-cost',
    request: `What is the pricing for running a serverless function? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsLambdaExecutionModule'],
  },
  {
    answerContains: ['AwsEcrImageTagModule'],
    area: 'design',
    id: 'design-image',
    request: `How do I package my app into a Docker image and upload it to a registry? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcrImageModule', '/sdk/octo-aws-cdk/class/AwsEcrImageTagModule'],
  },
  {
    answerContains: ['imageTagsToKeep'],
    area: 'design',
    id: 'h-image-keep',
    request: `How many previous versions of my built container images are kept? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcrImageModule'],
  },
  {
    answerContains: ['AwsCloudFrontInvalidationServiceModule'],
    area: 'design',
    id: 'h-cdn-cache',
    request:
      'I want to serve my website from a content delivery network and flush the cached copies after I publish a new ' +
      `version. ${ANSWER_ONLY}`,
    sources: [
      '/sdk/octo-aws-cdk/class/AwsCloudFrontInvalidationServiceModule',
      '/sdk/octo-aws-cdk/class/AwsCloudFrontServiceModule',
    ],
  },
  {
    answerContains: ['AwsMultiAzRegionModule'],
    area: 'design',
    id: 'h-vpc',
    request:
      'I want to run my containerized workloads inside an isolated virtual network spread across multiple data center ' +
      `zones. ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsMultiAzRegionModule'],
  },
  {
    answerContains: ['AwsLocalstackAccountModule'],
    area: 'design',
    id: 'h-localstack',
    request: `How can I test this on my own machine with an emulated cloud instead of a real cloud account? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsLocalstackAccountModule'],
  },
  {
    answerContains: ['AwsIniAccountModule', 'iniProfile'],
    area: 'design',
    id: 'h-aws-profile',
    request: `How do I authenticate with a named credentials profile from my local cloud config file? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsIniAccountModule'],
  },
  {
    answerContains: ['AwsEcsAlbServiceModule', 'AwsMultiAzRegionModule'],
    area: 'design',
    id: 'h-ecs-alb',
    request: `How do I distribute incoming traffic across my running containers with a load balancer? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcsAlbServiceModule'],
  },
  {
    answerContains: ['60', 'timeoutInSeconds'],
    area: 'design',
    id: 'spec-cloudfront-function-timeout',
    request: `What is the CloudFront timeout for a Lambda function behind it? ${ANSWER_ONLY}`,
    sources: ['/architectures/zero-cost-api-on-lambda', '/sdk/octo-aws-cdk/class/AwsCloudFrontServiceModule'],
  },
  {
    answerContains: ['reservedConcurrency'],
    area: 'design',
    id: 'spec-lambda-concurrency-limit',
    request: `How do I limit how many copies of my Lambda function run at once? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsLambdaExecutionModule'],
  },
  {
    answerContains: ['AwsServerlessRegionModule'],
    area: 'design',
    id: 'spec-region-without-a-vpc',
    request: `Which region should I use for Lambda functions if I want no VPC? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsServerlessRegionModule'],
  },
  {
    answerContains: ['bucketName', '63'],
    area: 'design',
    id: 'spec-bucket-name-input',
    request: `What goes in the bucket name input of the S3 storage module, and what are its rules? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsS3StorageServiceModule'],
  },
  {
    answerContains: ['AwsLambdaExecutionModule'],
    area: 'design',
    id: 'spec-run-my-api-without-managing-servers',
    request: `I want to run my API without managing servers. Which module runs it? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsLambdaExecutionModule'],
  },
  {
    answerContains: ['AwsEcsExecutionModule'],
    area: 'design',
    id: 'spec-long-running-websocket-server',
    request: `I have a long-running websocket server in a container. Which module should run it? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcsExecutionModule', '/sdk/octo-aws-cdk/class/AwsLambdaExecutionModule'],
  },
  {
    answerContains: ['READ_WRITE'],
    area: 'design',
    id: 'build-grant-table',
    request: `How do I let my compute instance read and write a NoSQL database table? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsServerModule', '/sdk/octo-aws-cdk/class/AwsServerDynamoDBAccessSchema'],
  },
  {
    answerContains: ['300', 'AwsEcsExecutionModule'],
    area: 'design',
    id: 'spec-how-long-does-an-ecs-deploy-take',
    request: `How long does an ECS deploy take, and does the service keep serving meanwhile? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcsExecutionModule'],
  },
  {
    answerContains: ['AwsEcsEnvironmentModule'],
    area: 'design',
    id: 'spec-staging-and-production-environments',
    request: `I want staging and production environments for my containers. ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcsEnvironmentModule'],
  },
  {
    answerContains: ['AwsCloudFrontServiceModule', 'AwsLambdaExecutionModule'],
    area: 'design',
    id: 'spec-an-api-on-lambda-that-costs-nothing',
    request: `I want an API on Lambda that costs nothing when idle. What does the setup look like? ${ANSWER_ONLY}`,
    sources: ['/architectures/zero-cost-api-on-lambda'],
  },
  {
    answerContains: ['imageTag'],
    area: 'design',
    id: 'spec-ship-a-new-version-of-my-lambda-code',
    request: `How do I ship a new version of my Lambda code? ${EXPLAIN_ONLY}`,
    sources: ['/architectures/zero-cost-api-on-lambda'],
  },
  {
    answerContains: ['aws-ecs-server'],
    area: 'design',
    id: 'spec-template-with-a-server-on-ecs',
    request: `Is there a template with a server on ECS I can start from? ${ANSWER_ONLY}`,
    sources: ['/docs/reference/templates'],
  },
  {
    answerContains: ['corsRules'],
    area: 'design',
    id: 'h2-cors',
    request: `How do I allow my web app on another domain to upload to the bucket? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsS3StorageServiceModule'],
  },
  {
    answerContains: ['lifecycleRules', 'expirationInDays'],
    area: 'design',
    id: 'h2-lifecycle-rules',
    request: `How do I expire old objects in a bucket after 30 days? ${ANSWER_ONLY}`,
    sources: [
      '/sdk/octo-aws-cdk/class/AwsS3StorageServiceModule',
      '/sdk/octo-aws-cdk/class/S3StorageLifecycleRuleSchema',
    ],
  },
  {
    answerContains: ['GlobalSecondaryIndexes'],
    area: 'design',
    id: 'h2-gsi',
    request: `How do I add a secondary index to my table? ${ANSWER_ONLY}`,
    sources: [
      '/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModule',
      '/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModuleSchema',
    ],
  },
  {
    answerContains: ['timeToLiveAttribute'],
    area: 'design',
    id: 'h2-ttl',
    request: `How do I delete table items automatically after a time? ${ANSWER_ONLY}`,
    sources: [
      '/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModule',
      '/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModuleSchema',
    ],
  },
  {
    answerContains: ['KeySchema'],
    area: 'design',
    id: 'h2-replace-warning',
    request: `Which changes to my table make octo recreate it? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsDynamoDBServiceModule'],
  },
  {
    answerContains: ['sidecars'],
    area: 'design',
    id: 'h2-sidecar',
    request: `How do I run a second container next to my app container? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcsExecutionModule'],
  },
  {
    answerContains: ['desiredCount'],
    area: 'design',
    id: 'h2-desired-count',
    request: `How do I run three copies of my container? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcsExecutionModule'],
  },
  {
    answerContains: ['AwsDeploymentModule'],
    area: 'design',
    id: 'h2-cpu-memory',
    request: `How do I give my function more memory? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsDeploymentModule'],
  },
  {
    answerContains: ['RESPONSE_STREAM'],
    area: 'design',
    id: 'h2-streaming',
    request: `Can I stream the response of my Lambda? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsLambdaExecutionModule'],
  },
  {
    answerContains: ['buildArguments'],
    area: 'design',
    id: 'h2-docker-build-args',
    request: `How do I pass build arguments to Docker when building my image? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsEcrImageTagModule'],
  },
  {
    answerContains: ['vpcCidrBlock'],
    area: 'design',
    id: 'h2-cidr',
    request: `How do I choose the IP range of my network? ${ANSWER_ONLY}`,
    sources: [
      '/sdk/octo-aws-cdk/class/AwsSingleAzRegionModule',
      '/sdk/octo-aws-cdk/class/AwsMultiAzRegionModule',
      '/sdk/octo-aws-cdk/class/AwsSimpleSubnetModule',
    ],
  },
  {
    answerContains: ['securityGroupRules'],
    area: 'design',
    id: 'h2-security-group',
    request: `How do I open port 443 to the internet on my server? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsServerModule', '/sdk/octo-aws-cdk/class/AwsEcsExecutionModule'],
  },
  {
    answerContains: ['iamStatements'],
    area: 'design',
    id: 'h2-raw-iam',
    request: `How do I give my code a permission octo has no grant for? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsServerModule'],
  },
  {
    answerContains: ['environmentVariables'],
    area: 'design',
    id: 'build-lambda-env',
    request: `How do I pass configuration variables to a serverless function? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsLambdaExecutionModuleSchema'],
  },

  // Building modules.
  {
    answerContains: ['create-module'],
    area: 'modules',
    id: 'spec-new-module-for-postgres',
    request: `How do I build a new module for Postgres? ${EXPLAIN_ONLY}`,
    sources: ['/docs/building-modules/anatomy-of-a-module', '/docs/building-modules/create-a-module'],
  },
  {
    answerContains: ['create-terraform-resource'],
    area: 'modules',
    id: 'build-tf-resource',
    request: `How do I define my own class that wraps a Terraform resource type? ${EXPLAIN_ONLY}`,
    sources: ['/docs/building-modules/create-a-terraform-resource'],
  },
  {
    answerContains: ['${{'],
    area: 'modules',
    id: 'build-ref-module',
    request: `How do I feed what one component produces into the settings of another in the YAML config? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/the-definition-file'],
  },
  {
    answerContains: ['${import'],
    area: 'modules',
    id: 'build-own-function',
    request: `How do I calculate a setting with my own custom code inside the YAML config file? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/the-definition-file'],
  },
  {
    answerContains: ['TestModuleContainer'],
    area: 'modules',
    id: 'build-test-module',
    request: `How do I write automated tests for my custom component? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/testing-a-module'],
  },
  {
    answerContains: ['uniqueProperties'],
    area: 'modules',
    id: 'spec-two-resources-with-the-same-name',
    request: `I'm writing my own resource class. How do I stop two resources getting the same name in AWS? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/create-a-terraform-resource'],
  },
  {
    answerContains: ['destroyLosesData'],
    area: 'modules',
    id: 'spec-mark-a-resource-whose-delete-loses-data',
    request: `How do I mark a resource whose delete loses data? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/create-a-terraform-resource'],
  },
  {
    answerContains: ['getRef'],
    area: 'modules',
    id: 'spec-make-one-resource-depend-on-another',
    request: `How do I make one resource depend on another? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/create-a-terraform-resource', '/docs/fundamentals/dependencies'],
  },
  {
    answerContains: ['preCommitHooks'],
    area: 'modules',
    id: 'build-hooks',
    request: `How do I run my code just before octo commits? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/hooks'],
  },
  {
    answerContains: ['actionOutputs'],
    area: 'modules',
    id: 'spec-change-a-resource-before-its-terraform',
    request: `How do I change a resource before its Terraform is written? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/hooks'],
  },
  {
    answerContains: ['create-app'],
    area: 'modules',
    id: 'build-new-project',
    request: `How do I get going from scratch with a fresh octo project? ${ANSWER_ONLY}`,
    sources: ['/docs/getting-started/installation', '/sdk/octo-build#createAppCommand'],
  },
  {
    answerContains: ['stores', 'statePath'],
    area: 'modules',
    id: 'build-other-app',
    request: `How do I read from a database table that belongs to a different project? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/building-on-other-apps'],
  },
  {
    answerContains: ['@Validate'],
    area: 'modules',
    id: 'build-validation',
    request: `How do I check that a value supplied to my component is acceptable? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/validation'],
  },
  {
    answerContains: ['AOverlay', 'getAnchorsMatchingSchema'],
    area: 'modules',
    id: 'spec-connect-two-models',
    request: `How do I connect two models from different modules? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/create-an-overlay', '/docs/fundamentals/overlays'],
  },
  {
    answerContains: ['AAnchor', 'BaseAnchorSchema'],
    area: 'modules',
    id: 'h-anchor-write',
    request: `How do I make information from one of my components available for other components to use? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/create-an-anchor'],
  },
  {
    answerContains: ['create-model'],
    area: 'modules',
    id: 'spec-create-a-model-of-my-own',
    request: `How do I create a model of my own? ${EXPLAIN_ONLY}`,
    sources: ['/docs/building-modules/create-a-model'],
  },
  {
    answerContains: ['AResource'],
    area: 'modules',
    id: 'h-external',
    request:
      'How do I manage something that has no existing provider by writing my own code that calls a remote API? ' +
      ANSWER_ONLY,
    sources: ['/docs/building-modules/create-an-external-resource'],
  },
  {
    answerContains: ['moduleId', 'moduleClass'],
    area: 'modules',
    id: 'h-same-module-twice',
    request: `Can I reuse one component definition to create two database tables? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/composing-modules', '/sdk/octo/class/Octo'],
  },
  {
    answerContains: ['dist/index.js'],
    area: 'modules',
    id: 'h-imports',
    request: `How do I reference components from my own package in the YAML configuration file? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/the-definition-file'],
  },
  {
    answerContains: ['OCTO_ENV_'],
    area: 'modules',
    id: 'h-env-file',
    request:
      'How do I keep sensitive values and account numbers in environment variables rather than in the config file? ' +
      ANSWER_ONLY,
    sources: ['/docs/using-octo/the-definition-file'],
  },
  {
    answerContains: ['OCTO_DEFINITION_FILE_PATH'],
    area: 'modules',
    id: 'h2-two-yaml',
    request: `How do I split my definition into several files? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/the-definition-file'],
  },
  {
    answerContains: ['@cost', '@replaces'],
    area: 'modules',
    id: 'spec-say-what-my-module-costs',
    request: `How do I say what my module costs and what a change replaces? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/documenting-a-module'],
  },
  {
    answerContains: ['@group'],
    area: 'modules',
    id: 'spec-document-my-module-so-an-agent-finds-it',
    request: `How do I document my module so an agent finds it? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/documenting-a-module'],
  },
  {
    answerContains: ['isModel'],
    area: 'modules',
    id: 'h2-module-input-type',
    request: `How do I make my module take another module's region as input? ${ANSWER_ONLY}`,
    sources: ['/docs/building-modules/create-a-module', '/docs/techniques/validation'],
  },

  // Concepts.
  {
    answerContains: ['Terragrunt', '.octo-tf'],
    area: 'concepts',
    id: 'explain-how',
    request: `How does the tool convert my declarative descriptions into Terraform code? ${ANSWER_ONLY}`,
    sources: ['/docs/fundamentals/how-octo-works'],
  },
  {
    answerContains: ['models.json'],
    area: 'concepts',
    id: 'explain-state',
    request: `What information does the tool persist between runs? ${ANSWER_ONLY}`,
    sources: ['/docs/fundamentals/state'],
  },
  {
    answerContains: ['parent', 'depends_on'],
    area: 'concepts',
    id: 'h-dependencies',
    request: `How is the order of creation determined? ${ANSWER_ONLY}`,
    sources: ['/docs/fundamentals/dependencies'],
  },

  // The lifecycle.
  {
    answerContains: ['lock', 'commit'],
    area: 'lifecycle',
    id: 'run-order',
    request: `What sequence of commands do I type to roll out my infrastructure? ${ANSWER_ONLY}`,
    sources: ['/docs/getting-started/the-lifecycle'],
  },
  {
    answerContains: ['.octo-tf'],
    area: 'lifecycle',
    id: 'spec-what-does-generate-do',
    request: `What does generate do? ${ANSWER_ONLY}`,
    sources: ['/docs/getting-started/the-lifecycle', '/sdk/octo-build#generateCommand'],
  },
  {
    answerContains: ['lockId'],
    area: 'lifecycle',
    id: 'run-lock',
    request: `What is the identifier that guards a deployment between the apply step and the commit step? ${ANSWER_ONLY}`,
    sources: ['/docs/getting-started/the-lifecycle', '/sdk/octo-build#lockCommand'],
  },
  {
    answerContains: ['mock_outputs'],
    area: 'lifecycle',
    id: 'h-confidence',
    request: `What does the 'uncertain' label mean in the validate results? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/reading-a-validate-report'],
  },
  {
    answerContains: ['drift', 'validate'],
    area: 'lifecycle',
    id: 'run-drift',
    request:
      'A teammate manually edited things in the cloud web UI and now reality differs from my records. How does octo ' +
      `show that? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/reading-a-validate-report'],
  },
  {
    answerContains: ['octo.yaml', 'allowDestroy'],
    area: 'lifecycle',
    id: 'spec-remove-one-bucket-from-my-stack',
    request: `Once a bucket is deployed, how do I remove it from my stack? ${EXPLAIN_ONLY}`,
    sources: ['/docs/using-octo/destroying-infrastructure'],
  },
  {
    answerContains: ['allowDestroy'],
    area: 'lifecycle',
    id: 'run-allow-destroy',
    request: `The deployment refuses to delete anything unless I flip a permission setting. Which one? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/destroying-infrastructure', '/sdk/octo-build#ApplyCommandArguments'],
  },
  {
    answerContains: ['/octo apply'],
    area: 'lifecycle',
    id: 'run-ci',
    request: `How do I automate rollouts from a repository's built-in workflow runner, on GitHub? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/github-actions-pipeline'],
  },
  {
    answerContains: ['RemoteStateProvider'],
    area: 'lifecycle',
    id: 'run-remote-state',
    request: `How do I keep the saved record of my infrastructure where my colleagues can all use it? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/state-providers'],
  },
  {
    answerContains: ['.octo-tf'],
    area: 'lifecycle',
    id: 'h2-regenerated-folder',
    request: `Which folder of my project can I delete and get back the same by running a command? ${ANSWER_ONLY}`,
    sources: ['/docs/getting-started/project-structure'],
  },
  {
    answerContains: ['Terragrunt', '1.6'],
    area: 'lifecycle',
    id: 'guide-installation',
    request: `What do I need to set up on my machine to use octo? ${ANSWER_ONLY}`,
    sources: ['/docs/getting-started/installation'],
  },
  {
    answerContains: ['rules.yaml'],
    area: 'lifecycle',
    id: 'guide-writing-rules',
    request: `How do I enforce a policy on my infrastructure before a deploy? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/writing-rules'],
  },
  {
    answerContains: ['@quadnix/octo-mcp'],
    area: 'lifecycle',
    id: 'h-agent',
    request: `How do I hook this tool up to my AI coding assistant? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/working-with-an-agent'],
  },
  {
    answerContains: ['Personal Access Token'],
    area: 'lifecycle',
    id: 'h2-mcp-sign-in',
    request: `How do I sign my agent in to octo? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/working-with-an-agent'],
  },

  // Recovering a run.
  {
    answerContains: ['--partial'],
    area: 'recovery',
    id: 'recover-apply-failed',
    request: `If a rollout stops in the middle with an error, how do I proceed? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/recovering-a-failed-run'],
  },
  {
    answerContains: ['lock --lockId'],
    area: 'recovery',
    id: 'recover-run-died',
    request: `If my shell closes mid-deployment and octo still thinks someone is working, what do I do? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/recovering-a-failed-run'],
  },
  {
    answerContains: ['aws sso login'],
    area: 'recovery',
    id: 'spec-account-credentials-have-ended',
    request: `Account "123456789012" credentials have ended! Sign in again. What do I do? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/troubleshooting'],
  },
  {
    answerContains: ['--partial'],
    area: 'recovery',
    id: 'spec-commit-failed-after-apply-succeeded',
    request: `If the commit fails after the apply succeeded, what do I do? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/recovering-a-failed-run'],
  },
  {
    answerContains: ['.octo-tf'],
    area: 'recovery',
    id: 'recover-plan-error',
    request:
      'If the infrastructure preview step throws an error while checking my changes, how do I debug it? ' + ANSWER_ONLY,
    sources: ['/docs/using-octo/troubleshooting'],
  },
  {
    answerContains: ['moved between module folders'],
    area: 'recovery',
    id: 'spec-rename-a-module',
    request: `I renamed a module's moduleId. What will validate say happens to its resources? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/reading-a-validate-report'],
  },
  {
    answerContains: ['unlock', 'lockId'],
    area: 'recovery',
    id: 'spec-release-a-stuck-lock',
    request: `How do I release a stuck lock? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-build#unlockCommand', '/docs/using-octo/recovering-a-failed-run'],
  },
  {
    answerContains: ['moduleId', 'does not exist'],
    area: 'recovery',
    id: 'h-compose-error',
    request:
      'If generate fails while assembling modules because a referenced module could not be found, what is usually ' +
      `wrong? ${ANSWER_ONLY}`,
    sources: ['/docs/using-octo/troubleshooting'],
  },
  {
    answerContains: ['--partial', 'lockId'],
    area: 'recovery',
    id: 'spec-ci-job-stopped-in-apply',
    request: `My CI job got cancelled in the middle of apply. How do I get back to a clean state? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/github-actions-pipeline', '/docs/using-octo/recovering-a-failed-run'],
  },

  // Upgrading.
  {
    answerContains: [NEWEST_RELEASE],
    area: 'upgrade',
    id: 'upgrade-what',
    request: `What is new or different in the most recent version of octo? ${ANSWER_ONLY}`,
    sources: ['/docs/reference/changelog'],
  },
  {
    answerContains: ['stateManagementServiceUrl'],
    area: 'upgrade',
    id: 'h2-upgrade-steps',
    request: `I'm moving from 0.2.3 to 0.2.4. What do I have to change? ${ANSWER_ONLY}`,
    sources: ['/docs/reference/changelog'],
  },

  // Events and listeners.
  {
    answerContains: ['OnEvent'],
    area: 'events',
    id: 'h-listener',
    request: `How do I get a chat message when a release is finished? ${EXPLAIN_ONLY}`,
    sources: ['/docs/techniques/events-and-listeners'],
  },
  {
    answerContains: ['.octo/archives'],
    area: 'events',
    id: 'h-journal',
    request: `Where is the history of earlier runs stored? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/events-and-listeners'],
  },
  {
    answerContains: ['JournalEventListener'],
    area: 'events',
    id: 'h2-audit-log',
    request: `How do I keep a record of who deployed what? ${ANSWER_ONLY}`,
    sources: ['/docs/techniques/events-and-listeners'],
  },
  {
    answerContains: ['CommandFailedEvent'],
    area: 'events',
    id: 'events-command-failed',
    request: `Which event tells me a command failed? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/CommandFailedEvent'],
  },
  {
    answerContains: ['ValidateModeCompletedEvent'],
    area: 'events',
    id: 'events-validate-report',
    request: `Which event carries the validate report, for my own listener? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/ValidateModeCompletedEvent'],
  },
  {
    answerContains: ['LoggingEventListener'],
    area: 'events',
    id: 'listeners-terminal',
    request: `What logs octo to the terminal? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-event-listeners/class/LoggingEventListener'],
  },
  {
    answerContains: ['JournalEventListener'],
    area: 'events',
    id: 'listeners-journal',
    request: `What writes the journal of a command? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-event-listeners/class/JournalEventListener'],
  },
  {
    answerContains: ['JournalFile'],
    area: 'events',
    id: 'listeners-journal-file',
    request: `What does a journal file hold, and which type describes it? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-event-listeners-types#JournalFile'],
  },

  // The SDK.
  {
    answerContains: ['AModel'],
    area: 'sdk',
    id: 'models-base-class',
    request: `What is the base class of every model? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/AModel'],
  },
  {
    answerContains: ['AwsS3StorageServiceAnchor', 'bucketName'],
    area: 'sdk',
    id: 'anchors-s3',
    request: `Which anchor does an S3 bucket module expose, and what does it hold? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsS3StorageServiceAnchorSchema'],
  },
  {
    answerContains: ['AwsRegionAnchorSchema'],
    area: 'sdk',
    id: 'anchors-region',
    request: `How do I read the AWS region id from a region anchor? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/AwsRegionAnchorSchema'],
  },
  {
    answerContains: ['ModelStateFile'],
    area: 'sdk',
    id: 'types-models-json',
    request: `I want to read octo's models.json from my own code. Which type describes its shape? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-types#ModelSerializedOutput', '/sdk/octo-types#ModelStateFile'],
  },
  {
    answerContains: ['ModuleSchemaInputs'],
    area: 'sdk',
    id: 'types-module-inputs',
    request: `What is the type of a module's inputs as a caller passes them? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo#ModuleSchemaInputs'],
  },
  {
    answerContains: ['Schema<'],
    area: 'sdk',
    id: 'functions-schema',
    request: `How do I declare a schema property with a default value? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/function/Schema'],
  },
  {
    answerContains: ['registerFactory', '@Factory'],
    area: 'sdk',
    id: 'functions-container',
    request: `Where do I register a factory so octo can resolve it? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/Container', '/sdk/octo/function/Factory'],
  },
  {
    answerContains: ['DiffAction', 'REPLACE'],
    area: 'sdk',
    id: 'functions-diff-action',
    request: `What can the action of a diff be, and what does each mean? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/enum/DiffAction'],
  },
  {
    answerContains: ['LocalStateProvider'],
    area: 'sdk',
    id: 'services-local-state',
    request: `How do I keep state in a directory on my disk? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/LocalStateProvider', '/docs/techniques/state-providers'],
  },
  {
    answerContains: ['boundedName'],
    area: 'sdk',
    id: 'utilities-string',
    request: `How do I fit a resource name into a provider's length limit? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/StringUtility'],
  },
  {
    answerContains: ['HclUtility'],
    area: 'sdk',
    id: 'utilities-hcl',
    request: `How do I parse the HCL octo rendered, in code? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/HclUtility'],
  },
  {
    answerContains: ['AOverlay'],
    area: 'sdk',
    id: 'overlays-base-class',
    request: `What is the base class of an overlay? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/AOverlay'],
  },
  {
    answerContains: ['BaseAnchorSchema'],
    area: 'sdk',
    id: 'overlays-anchor-schema',
    request: `What does every anchor schema extend? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/BaseAnchorSchema'],
  },
  {
    answerContains: ['loadModule'],
    area: 'sdk',
    id: 'main-entry-point',
    request: `How do I use octo from my own script instead of the CLI? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/Octo'],
  },
  {
    answerContains: ['violations'],
    area: 'sdk',
    id: 'rules-result',
    request: `What does one rule's result hold? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-types#RuleResult'],
  },
  {
    answerContains: ['ATerraformResource'],
    area: 'sdk',
    id: 'resources-terraform-base',
    request: `What is the base class of a Terraform resource? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/ATerraformResource'],
  },
  {
    answerContains: ['Projection'],
    area: 'sdk',
    id: 'resources-dynamodb-index',
    request: `How is a table's secondary index described as a resource? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-aws-cdk/class/DynamoDBSecondaryIndexSchema'],
  },

  // Errors.
  {
    answerContains: ['SchemaValidationError'],
    area: 'errors',
    id: 'errors-schema-validation',
    request: `A schema value failed validation. Which error is that? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/SchemaValidationError'],
  },
  {
    answerContains: ['RuleViolationError'],
    area: 'errors',
    id: 'errors-rule-violation',
    request: `Generate refused because a rule failed. Which error is that? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/RuleViolationError'],
  },
  {
    answerContains: ['ResourceActionTimeoutTransactionError', 'actionTimeoutInMs'],
    area: 'errors',
    id: 'errors-action-timeout',
    request: `A resource action took too long and octo gave up. Which error is that, and how do I allow more time? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo/class/ResourceActionTimeoutTransactionError'],
  },

  // The CLI.
  {
    answerContains: ['outputDir'],
    area: 'cli',
    id: 'cli-generate-flags',
    request: `What options does generate take? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-build#GenerateCommandArguments'],
  },
  {
    answerContains: ['get-response'],
    area: 'cli',
    id: 'cli-get-response',
    request: `How do I get the ARN octo recorded for a resource as JSON? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-build#getResponseCommand'],
  },
  {
    answerContains: ['check-rules'],
    area: 'cli',
    id: 'cli-check-rules',
    request: `How do I test the rules file against the graph before a run? ${ANSWER_ONLY}`,
    sources: ['/sdk/octo-build#checkRulesCommand'],
  },

  // The project's own state, rules and code.
  {
    answerContains: ['invoices-bucket-module', 'logs-bucket-module'],
    area: 'project',
    id: 'project-which-modules',
    request: `List everything octo manages in this project. ${ANSWER_ONLY}`,
    sources: [{ recorded: 'newestGraph' }],
  },
  {
    answerContains: ['us-east-1', 'app-region-east'],
    area: 'project',
    id: 'project-region',
    request: `Where in the world do my buckets live? ${ANSWER_ONLY}`,
    sources: [{ recorded: 'newestGraph', section: 'region=app-region-east,account=000000000000,app=acme-billing' }],
  },
  {
    answerContains: ['reports-bucket-module', 'region-modul'],
    area: 'project',
    id: 'project-last-failed',
    request: `Octo just errored. What went wrong? ${ANSWER_ONLY}`,
    sources: [{ recorded: 'failedGenerate' }],
  },
  {
    answerContains: ['acme-uploads-knowledge-eval'],
    area: 'project',
    id: 'project-data-loss',
    request: `Is anything deleted by the change I validated? ${ANSWER_ONLY}`,
    sources: [{ recorded: 'newestValidate', section: 'report' }],
  },
  {
    answerContains: [OCTO_VERSION],
    area: 'project',
    id: 'project-octo-version',
    request: `What version of octo deployed last? ${ANSWER_ONLY}`,
    sources: [{ recorded: 'newestApply' }],
  },
  {
    answerContains: ['reports-bucket-module'],
    area: 'project',
    id: 'project-newest-archive',
    request: `Show me the state octo recorded last time. ${ANSWER_ONLY}`,
    sources: [{ recorded: 'newestGraph' }],
  },
  {
    answerContains: ['uploads-bucket-module'],
    area: 'project',
    id: 'project-first-archive',
    request: `Show me the earliest recorded state. ${ANSWER_ONLY}`,
    sources: [{ recorded: 'firstGraph' }],
  },
  {
    answerContains: ['buckets-block-public-access', 'module-ids-end-in-module'],
    area: 'project',
    id: 'project-rules',
    request: `What policies does this project enforce? ${ANSWER_ONLY}`,
    sources: ['rule:buckets-block-public-access', 'rule:module-ids-end-in-module'],
  },
  {
    answerContains: ['costCenter'],
    area: 'project',
    id: 'project-module-billing-app',
    request: `What does the module in this project that names the billing app take? ${ANSWER_ONLY}`,
    sources: ['project:src/modules/app/acme-billing-app/acme-billing-app.module.ts#AcmeBillingAppModule'],
  },
];
