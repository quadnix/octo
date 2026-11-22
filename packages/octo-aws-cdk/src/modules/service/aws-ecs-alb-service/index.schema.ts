import {
  type Execution,
  ExecutionSchema,
  type Region,
  RegionSchema,
  Schema,
  type Subnet,
  SubnetSchema,
  Validate,
} from '@quadnix/octo';
import { AwsEcsServiceAnchorSchema } from '../../../anchors/aws-ecs/aws-ecs-service.anchor.schema.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import {
  AlbListenerActionFixedResponseActionSchema,
  AlbListenerActionForwardConfigSchema,
  AlbListenerActionRedirectActionSchema,
  AlbListenerRuleHostHeaderConditionSchema,
  AlbListenerRuleHttpHeaderConditionSchema,
  AlbListenerRuleHttpRequestMethodConditionSchema,
  AlbListenerRulePathPatternConditionSchema,
  AlbListenerRuleQueryStringConditionSchema,
  AlbListenerRuleSourceIpConditionSchema,
  AlbListenerSchema,
} from '../../../resources/alb-listener/index.schema.js';
import { AlbTargetGroupHealthCheckSchema } from '../../../resources/alb-target-group/index.schema.js';

/**
 * One target group of the load balancer: the container of an ECS execution that receives the requests a
 * listener forwards to it, and how the load balancer checks it is healthy.
 *
 * @group Modules/Service/AwsEcsAlbService
 *
 * @hideconstructor
 */
export class AwsEcsAlbServiceModuleTargetGroupSchema {
  /**
   * The container receiving the requests, by the `name` the execution gives it.
   */
  @Validate({ options: { maxLength: 20, minLength: 1 } })
  containerName = Schema<string>();

  /**
   * The port the container listens on, one of the ports the execution gives it.
   */
  @Validate({ options: { maxLength: 65535, minLength: 0 } })
  containerPort = Schema<number>();

  /**
   * The execution whose tasks receive the requests, from `AwsEcsExecutionModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsEcsServiceAnchorSchema }], NODE_NAME: 'execution' },
      },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleTargetGroupSchema['execution']): ExecutionSchema[] => [value.synth()],
      options: {
        isSchema: { schema: ExecutionSchema },
      },
    },
  ])
  execution = Schema<Execution>();

  /**
   * How the load balancer checks a task is healthy before sending it requests, and how often. See
   * {@link AlbTargetGroupHealthCheckSchema}.
   */
  @Validate({
    options: { isSchema: { schema: AlbTargetGroupHealthCheckSchema } },
  })
  healthCheck = Schema<AlbTargetGroupHealthCheckSchema>();

  /**
   * The target group's name, unique in the load balancer, which a listener's action names as
   * `targetGroupName`.
   */
  @Validate({ options: { maxLength: 32, minLength: 1 } })
  Name = Schema<string>();
}

/**
 * `AwsEcsAlbServiceModuleSchema` is the input schema for the `AwsEcsAlbServiceModule` module: one
 * Application Load Balancer, the subnets it sits in, the ports it listens on, and which requests reach
 * which execution.
 *
 * @group Modules/Service/AwsEcsAlbService
 *
 * @hideconstructor
 *
 * @see {@link AwsEcsAlbServiceModule} to learn more about the `AwsEcsAlbServiceModule` module.
 */
export class AwsEcsAlbServiceModuleSchema {
  /**
   * The load balancer's name, unique in its region, at most 32 characters.
   */
  @Validate({ options: { minLength: 1 } })
  albName = Schema<string>();

  /**
   * The ports the load balancer listens on, each over plain HTTP, and what it does with a request:
   * * `Port` - the port it listens on, e.g. `80`.
   * * `rules` - rules matched in priority order, each with conditions on the request (`host-header`,
   *   `http-header`, `http-request-method`, `path-pattern`, `query-string` or `source-ip`) and the action
   *   taken when they match. May be empty.
   * * `DefaultActions` - exactly one action, taken when no rule matches.
   *
   * An action is `forward` to target groups, `redirect` to another URL, or `fixed-response` with a body
   * of its own.
   */
  @Validate<unknown>([
    {
      options: { minLength: 1 },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): number[] => value.map((v) => v.Port),
      options: { maxLength: 65535, minLength: 1 },
    },
    {
      // DefaultActions array must be of length 1.
      destruct: (
        value: AwsEcsAlbServiceModuleSchema['listeners'],
      ): [AlbListenerSchema['properties']['DefaultActions']] => [value.map((v) => v.DefaultActions).flat()],
      options: { maxLength: 1, minLength: 1 },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerActionFixedResponseActionSchema[] =>
        value.map((v) => v.DefaultActions.filter((a) => a.actionType === 'fixed-response').map((a) => a.action)).flat(),
      options: { isSchema: { schema: AlbListenerActionFixedResponseActionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerActionForwardConfigSchema[] =>
        value.map((v) => v.DefaultActions.filter((a) => a.actionType === 'forward').map((a) => a.action)).flat(),
      options: { isSchema: { schema: AlbListenerActionForwardConfigSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerActionRedirectActionSchema[] =>
        value.map((v) => v.DefaultActions.filter((a) => a.actionType === 'redirect').map((a) => a.action)).flat(),
      options: { isSchema: { schema: AlbListenerActionRedirectActionSchema } },
    },
    {
      // rules array can be empty.
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): [AlbListenerSchema['properties']['rules']] => [
        value.map((v) => v.rules).flat(),
      ],
      options: { minLength: 0 },
    },
    {
      // Each rule must have at least one action.
      destruct: (
        value: AwsEcsAlbServiceModuleSchema['listeners'],
      ): AlbListenerSchema['properties']['rules'][0]['actions'][] =>
        value.map((v) => v.rules.map((r) => r.actions)).flat(),
      options: { minLength: 1 },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerActionFixedResponseActionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.actions)
              .flat()
              .filter((a) => a.actionType === 'fixed-response')
              .map((a) => a.action),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerActionFixedResponseActionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerActionForwardConfigSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.actions)
              .flat()
              .filter((a) => a.actionType === 'forward')
              .map((a) => a.action),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerActionForwardConfigSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerActionRedirectActionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.actions)
              .flat()
              .filter((a) => a.actionType === 'redirect')
              .map((a) => a.action),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerActionRedirectActionSchema } },
    },
    {
      // Each rule must have at least one condition.
      destruct: (
        value: AwsEcsAlbServiceModuleSchema['listeners'],
      ): AlbListenerSchema['properties']['rules'][0]['conditions'][] =>
        value.map((v) => v.rules.map((r) => r.conditions)).flat(),
      options: { minLength: 1 },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerRuleHostHeaderConditionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.conditions)
              .flat()
              .filter((c) => c.conditionType === 'host-header')
              .map((c) => c.condition),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerRuleHostHeaderConditionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerRuleHttpHeaderConditionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.conditions)
              .flat()
              .filter((c) => c.conditionType === 'http-header')
              .map((c) => c.condition),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerRuleHttpHeaderConditionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerRuleHttpRequestMethodConditionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.conditions)
              .flat()
              .filter((c) => c.conditionType === 'http-request-method')
              .map((c) => c.condition),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerRuleHttpRequestMethodConditionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerRulePathPatternConditionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.conditions)
              .flat()
              .filter((c) => c.conditionType === 'path-pattern')
              .map((c) => c.condition),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerRulePathPatternConditionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerRuleQueryStringConditionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.conditions)
              .flat()
              .filter((c) => c.conditionType === 'query-string')
              .map((c) => c.condition),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerRuleQueryStringConditionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): AlbListenerRuleSourceIpConditionSchema[] =>
        value
          .map((v) =>
            v.rules
              .map((r) => r.conditions)
              .flat()
              .filter((c) => c.conditionType === 'source-ip')
              .map((c) => c.condition),
          )
          .flat(),
      options: { isSchema: { schema: AlbListenerRuleSourceIpConditionSchema } },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['listeners']): number[] =>
        value.map((v) => v.rules.map((r) => r.Priority)).flat(),
      options: { maxLength: 999, minLength: 1 },
    },
  ])
  listeners = Schema<Pick<AlbListenerSchema['properties'], 'DefaultActions' | 'Port' | 'rules'>[]>();

  /**
   * The region the load balancer is in, from `AwsMultiAzRegionModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsRegionAnchorSchema }], NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['region']): RegionSchema[] => [value.synth()],
      options: {
        isSchema: { schema: RegionSchema },
      },
    },
  ])
  region = Schema<Region>();

  /**
   * The public subnets the load balancer sits in, from `AwsSimpleSubnetModule`: at least two, in
   * different availability zones.
   */
  @Validate<unknown>([
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['subnets']): Subnet[] => value!,
      options: {
        isModel: { NODE_NAME: 'subnet' },
      },
    },
    {
      destruct: (value: AwsEcsAlbServiceModuleSchema['subnets']): SubnetSchema[] => value.map((v) => v.synth()),
      options: {
        isSchema: { schema: SubnetSchema },
      },
    },
  ])
  subnets = Schema<Subnet[]>();

  /**
   * The target groups a listener's `forward` action sends requests to. See
   * {@link AwsEcsAlbServiceModuleTargetGroupSchema}.
   */
  @Validate({
    destruct: (value: AwsEcsAlbServiceModuleSchema['targets']): AwsEcsAlbServiceModuleTargetGroupSchema[] => value!,
    options: { isSchema: { schema: AwsEcsAlbServiceModuleTargetGroupSchema } },
  })
  targets? = Schema<AwsEcsAlbServiceModuleTargetGroupSchema[]>([]);
}
