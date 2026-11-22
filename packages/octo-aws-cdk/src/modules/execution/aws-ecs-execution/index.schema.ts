import {
  type Deployment,
  DeploymentSchema,
  type Environment,
  EnvironmentSchema,
  type Filesystem,
  FilesystemSchema,
  Schema,
  type Subnet,
  SubnetSchema,
  Validate,
} from '@quadnix/octo';
import { AwsDeploymentAnchorSchema } from '../../../anchors/aws-deployment/aws-deployment.anchor.schema.js';
import { AwsEcsClusterAnchorSchema } from '../../../anchors/aws-ecs/aws-ecs-cluster.anchor.schema.js';
import { AwsEfsAnchorSchema } from '../../../anchors/aws-efs/aws-efs.anchor.schema.js';
import { AwsSecurityGroupAnchorRuleSchema } from '../../../anchors/aws-security-group/aws-security-group.anchor.schema.js';
import type { CloudWatchLogGroupSchema } from '../../../resources/cloudwatch-log-group/index.schema.js';

/**
 * How one container of an ECS execution runs its deployment's image: its name, whether the task needs
 * it, the command it starts with and the ports it listens on.
 *
 * @group Modules/Execution/AwsEcsExecution
 *
 * @hideconstructor
 */
export class AwsEcsExecutionModuleDeploymentContainerPropertiesImageSchema {
  /**
   * The command the container starts with, one argument per element, e.g. `['node', 'main.js']`. Left
   * out, the deployment's `command` applies; ECS needs one of them.
   */
  @Validate({
    destruct: (value: AwsEcsExecutionModuleDeploymentContainerPropertiesImageSchema['command']): string[][] =>
      value ? [value] : [],
    options: { minLength: 1 },
  })
  command? = Schema<string[] | null>(null);

  /**
   * Whether the task needs this container: when an essential container stops, ECS stops the whole task
   * and starts a new one.
   */
  @Validate({ options: { minLength: 1 } })
  essential = Schema<boolean>();

  /**
   * The container's name in the task, which a load balancer's target names to reach it.
   */
  @Validate({ options: { minLength: 1 } })
  name = Schema<string>();

  /**
   * The ports the container listens on, each a `containerPort` and its `protocol`, `tcp` or `udp`. Left
   * out, the deployment's `ports` apply.
   */
  @Validate({
    destruct: (value: AwsEcsExecutionModuleDeploymentContainerPropertiesImageSchema['ports']): string[] => {
      const values: string[] = [];
      for (const portMapping of value!) {
        values.push(String(portMapping.containerPort), portMapping.protocol);
      }
      return values;
    },
    options: { minLength: 1 },
  })
  ports? = Schema<
    {
      containerPort: number;
      protocol: 'tcp' | 'udp';
    }[]
  >([]);
}

/**
 * What one container of an ECS execution is given: its CPU, its memory and how it runs its image.
 *
 * @group Modules/Execution/AwsEcsExecution
 *
 * @hideconstructor
 */
export class AwsEcsExecutionModuleDeploymentContainerPropertiesSchema {
  /**
   * The CPU units of the whole task, where 1024 units are one vCPU; read from `main` only. Left out, the
   * main deployment's `cpu` applies.
   */
  @Validate({ destruct: (value: number | null): number[] => (value ? [value] : []), options: { minLength: 1 } })
  cpu? = Schema<(256 | 512 | 1024 | 2048 | 4096 | 8192 | 16384) | null>(null);

  /**
   * How the container runs its image. See {@link AwsEcsExecutionModuleDeploymentContainerPropertiesImageSchema}.
   */
  @Validate({
    options: { isSchema: { schema: AwsEcsExecutionModuleDeploymentContainerPropertiesImageSchema } },
  })
  image = Schema<AwsEcsExecutionModuleDeploymentContainerPropertiesImageSchema>();

  /**
   * The memory of the whole task, in MiB, a size ECS pairs with its CPU; read from `main` only. Left
   * out, the main deployment's `memory` applies.
   */
  @Validate({ destruct: (value: number | null): number[] => (value ? [value] : []), options: { minLength: 1 } })
  memory? = Schema<number | null>(null);
}

/**
 * `AwsEcsExecutionModuleSchema` is the input schema for the `AwsEcsExecutionModule` module: which
 * deployments run as one ECS service, in which environment and subnet, how many tasks, and what they may
 * reach.
 *
 * @group Modules/Execution/AwsEcsExecution
 *
 * @hideconstructor
 *
 * @see {@link AwsEcsExecutionModule} to learn more about the `AwsEcsExecutionModule` module.
 */
export class AwsEcsExecutionModuleSchema {
  /**
   * The deployments the task runs, each with its `containerProperties`. `main` is the server the
   * execution is for; each of `sidecars` runs beside it in the same task, such as a log shipper or a
   * proxy, and sets only its `image`.
   */
  @Validate<unknown>([
    {
      destruct: (value: AwsEcsExecutionModuleSchema['deployments']): Deployment[] => [
        value.main.deployment,
        ...value.sidecars.map((d) => d.deployment),
      ],
      options: {
        isModel: { anchors: [{ schema: AwsDeploymentAnchorSchema }], NODE_NAME: 'deployment' },
      },
    },
    {
      destruct: (value: AwsEcsExecutionModuleSchema['deployments']): DeploymentSchema[] => [
        value.main.deployment.synth(),
        ...value.sidecars.map((d) => d.deployment.synth()),
      ],
      options: {
        isSchema: { schema: DeploymentSchema },
      },
    },
    {
      destruct: (
        value: AwsEcsExecutionModuleSchema['deployments'],
      ): AwsEcsExecutionModuleDeploymentContainerPropertiesSchema[] => [
        value.main.containerProperties,
        ...value.sidecars.map((d) => d.containerProperties),
      ],
      options: { isSchema: { schema: AwsEcsExecutionModuleDeploymentContainerPropertiesSchema } },
    },
  ])
  deployments = Schema<{
    main: {
      containerProperties: AwsEcsExecutionModuleDeploymentContainerPropertiesSchema;
      deployment: Deployment;
    };
    sidecars: {
      containerProperties: Pick<AwsEcsExecutionModuleDeploymentContainerPropertiesSchema, 'image'>;
      deployment: Deployment;
    }[];
  }>();

  /**
   * How many tasks the service keeps running at once. ECS replaces a task that stops.
   */
  @Validate({ options: { minLength: 1 } })
  desiredCount = Schema<number>();

  /**
   * The environment to run in, from `AwsEcsEnvironmentModule`; its ECS cluster runs the tasks.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsEcsClusterAnchorSchema }], NODE_NAME: 'environment' },
      },
    },
    {
      destruct: (value: AwsEcsExecutionModuleSchema['environment']): [EnvironmentSchema] => [value.synth()],
      options: {
        isSchema: { schema: EnvironmentSchema },
      },
    },
  ])
  environment = Schema<Environment>();

  /**
   * Environment variables for every container of the task, on top of the environment's own. A key is two
   * or more letters, digits or underscores; a value is not empty.
   */
  @Validate([
    {
      destruct: (value: Record<string, string>): string[] => Object.keys(value),
      options: { regex: /^\w{2,}\b$/ },
    },
    {
      destruct: (value: Record<string, string>): string[] => Object.values(value),
      options: { regex: /^.+$/ },
    },
  ])
  environmentVariables? = Schema<Record<string, string>>({});

  /**
   * A unique identifier for this execution. It names the IAM role the task runs as, and IAM role names
   * are shared by every region of an account, so it must be unique within the account.
   */
  @Validate({ options: { minLength: 1 } })
  executionId = Schema<string>();

  /**
   * The EFS filesystems every container mounts at `/mnt/<filesystemName>`, from
   * `AwsEfsFilesystemModule`. The subnet must mount each one first, through its `localFilesystems`.
   */
  @Validate([
    {
      destruct: (value: AwsEcsExecutionModuleSchema['filesystems']): Filesystem[] => value!,
      options: {
        isModel: { anchors: [{ schema: AwsEfsAnchorSchema }], NODE_NAME: 'filesystem' },
      },
    },
    {
      destruct: (value: AwsEcsExecutionModuleSchema['filesystems']): FilesystemSchema[] => value!.map((v) => v.synth()),
      options: {
        isSchema: { schema: FilesystemSchema },
      },
    },
  ])
  filesystems? = Schema<Filesystem[]>([]);

  /**
   * How many days the containers' logs are kept before CloudWatch deletes them: one of 1, 3, 5, 7, 14,
   * 30, 60, 90, 120, 150, 180, 365, 400, 545, 731, 1096, 1827, 2192, 2557, 2922, 3288 or 3653.
   */
  @Validate({
    destruct: (value: AwsEcsExecutionModuleSchema['logRetentionInDays']): string[] => [String(value)],
    options: {
      regex: /^(1|3|5|7|14|30|60|90|120|150|180|365|400|545|731|1096|1827|2192|2557|2922|3288|3653)$/,
    },
  })
  logRetentionInDays? = Schema<CloudWatchLogGroupSchema['properties']['retentionInDays']>(30);

  /**
   * Security group rules to apply to the execution.
   * The execution's one security group holds these together with the rules of each deployment's server.
   */
  @Validate({
    destruct: (value: AwsEcsExecutionModuleSchema['securityGroupRules']): AwsSecurityGroupAnchorRuleSchema[] => value!,
    options: { isSchema: { schema: AwsSecurityGroupAnchorRuleSchema } },
  })
  securityGroupRules? = Schema<AwsSecurityGroupAnchorRuleSchema[]>([]);

  /**
   * The subnet the tasks run in, from `AwsSimpleSubnetModule`. Its type decides whether they reach the
   * internet, and through what.
   */
  @Validate([
    {
      options: {
        isModel: { NODE_NAME: 'subnet' },
      },
    },
    {
      destruct: (value: AwsEcsExecutionModuleSchema['subnet']): SubnetSchema[] => [value.synth()],
      options: {
        isSchema: { schema: SubnetSchema },
      },
    },
  ])
  subnet = Schema<Subnet>();
}
