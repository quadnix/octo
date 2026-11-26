import { AModule, type Account, AccountType, Module, ModuleError, StringUtility, hasNodeName } from '@quadnix/octo';
import { AwsCloudFrontAnchor } from '../../../anchors/aws-cloudfront/aws-cloudfront.anchor.js';
import { AwsEcsAlbAnchorSchema } from '../../../anchors/aws-ecs/aws-ecs-alb.anchor.schema.js';
import { AwsLambdaFunctionAnchorSchema } from '../../../anchors/aws-lambda/aws-lambda-function.anchor.schema.js';
import { AwsS3StorageServiceAnchorSchema } from '../../../anchors/aws-s3-storage-service/aws-s3-storage-service.anchor.schema.js';
import { type AwsCloudFrontServiceModuleRouteSchema, AwsCloudFrontServiceModuleSchema } from './index.schema.js';
import { AwsCloudFrontService } from './models/service/index.js';
import { AwsCloudFrontAlbOriginOverlay } from './overlays/aws-cloudfront-alb-origin/index.js';
import { AwsCloudFrontLambdaOriginOverlay } from './overlays/aws-cloudfront-lambda-origin/index.js';
import { AwsCloudFrontS3OriginOverlay } from './overlays/aws-cloudfront-s3-origin/index.js';

/**
 * `AwsCloudFrontServiceModule` creates one CloudFront distribution serving buckets and Lambda functions over HTTPS from
 * the edge, with its `origins`, `routes`, cache and header policies, `functions`, and your own domain (`aliases`,
 * `certificateArn`).
 *
 * It is given its origins, the models it serves, and its routes, the paths that pick an origin, the
 * way CloudFront itself is configured. For each source it creates an overlay, and grants the
 * distribution access to it through an origin access control: for a bucket from
 * `AwsS3StorageServiceModule`, a statement in the bucket's policy; for a Lambda function from
 * `AwsLambdaExecutionModule`, a permission of its own admitting this distribution to call the function
 * through its URL, even a function of an app this one extends. An ALB from `AwsEcsAlbServiceModule` is reached over HTTP
 * through its DNS name, and is granted nothing: it still answers anyone who calls it directly. It sits
 * under the account. To drop the edges' copies of a source's files when they change, add
 * `AwsCloudFrontInvalidationServiceModule`.
 *
 * It creates a CloudFront Function from each file in `functions`, which a route runs by name.
 *
 * A route whose origin is a Lambda function or an ALB defaults to every method, no caching, and every
 * viewer header but `Host`. Behind a Lambda function, a client sending a body - a `POST` or a `PUT` -
 * must also send its SHA-256 in the `x-amz-content-sha256` header, because CloudFront signs the request
 * it forwards to the function. CloudFront waits 60 seconds for the function, so a function with a
 * longer timeout is rejected.
 *
 * @cost CloudFront bills data delivered to viewers (about $0.085 per GB in North America and Europe) and requests
 * (about $0.01 per 10,000 HTTPS requests), after an always-free 1 TB and 10 million requests a month. A CloudFront
 * Function bills about $0.10 per million invocations after 2 million free. `priceClass` `PriceClass_100` serves
 * only from North America and Europe, the cheapest edges. Transfer from an S3 origin to CloudFront is free.
 *
 * @downtime None: a change updates the distribution in place, and every edge serves the old configuration until
 * the new one reaches it, which takes a few minutes.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Account, type Service, stub } from '@quadnix/octo';
 * import { AwsCloudFrontServiceModule } from '@quadnix/octo-aws-cdk/modules/service/aws-cloudfront-service';
 *
 * octo.loadModule(AwsCloudFrontServiceModule, 'my-distribution-module', {
 *   account: stub<Account>('${{my-account-module.model.account}}'),
 *   aliases: ['www.example.com'],
 *   certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/0a1b2c3d-4e5f-6a7b-8c9d-0e1f2a3b4c5d',
 *   defaultRootObject: 'index.html',
 *   distributionName: 'my-website',
 *   errorResponses: [{ errorCode: 403, responseCode: 404, responsePagePath: '/error.html' }],
 *   origins: [
 *     { originId: 'site', source: stub<Service>('${{my-content-module.model.service}}') },
 *   ],
 *   routes: [
 *     { originId: 'site', pathPattern: '/assets/*' },
 *     { originId: 'site' },
 *   ],
 * });
 * ```
 *
 * @group Modules/Service/AwsCloudFrontService
 *
 * @limit CloudFront waits at most 60 seconds for an origin to answer, so a Lambda function with a longer timeout
 * is rejected. A body sent to a Lambda function must carry its SHA-256 in `x-amz-content-sha256`.
 *
 * @limit `certificateArn` must name an ACM certificate in `us-east-1`, whatever region the origins are in, and it
 * is required with `aliases`.
 *
 * @limit A CloudFront Function's code is at most 10 KB, and it can neither reach the network nor read a request
 * body.
 *
 * @limit No WAF web ACL can be attached, so the distribution cannot block requests by rule, address or rate.
 *
 * @limit The distribution serves every country: no geographic restriction can be set.
 *
 * @limit No origin has a failover origin: when an origin fails, the request fails.
 *
 * @limit An S3 origin is a bucket of this app: a bucket an extended or stored app holds cannot be served.
 *
 * @limit Custom error responses apply to every route of the distribution, so a route cannot have an error page of
 * its own.
 *
 * @limit The distribution writes no access logs.
 *
 * @limit With `certificateArn`, viewers connect over SNI only, with TLS 1.2 as the oldest protocol; a client without
 * SNI cannot connect.
 *
 * @losesData Nothing: a distribution holds no data, only cached copies of its origins.
 *
 * @reference Resources {@link AlbSchema}
 * @reference Resources {@link CloudFrontDistributionSchema}
 * @reference Resources {@link CloudFrontFunctionSchema}
 * @reference Resources {@link LambdaFunctionSchema}
 * @reference Resources {@link S3StorageSchema}
 *
 * @replaces Changing `account` replaces the distribution and its address. Every other input changes it in place.
 *
 * @see {@link AwsCloudFrontServiceModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Service](/sdk/octo/class/Service) to learn more about the `Service` model.
 */
@Module<AwsCloudFrontServiceModule>('@octo', AwsCloudFrontServiceModuleSchema)
export class AwsCloudFrontServiceModule extends AModule<AwsCloudFrontServiceModuleSchema, AwsCloudFrontService> {
  /**
   * Validates the origins and routes, creates the distribution's service under the account, and an
   * overlay for each origin's source.
   */
  async onInit(
    inputs: AwsCloudFrontServiceModuleSchema,
  ): Promise<
    [
      AwsCloudFrontService,
      ...(AwsCloudFrontAlbOriginOverlay | AwsCloudFrontLambdaOriginOverlay | AwsCloudFrontS3OriginOverlay)[],
    ]
  > {
    const account = inputs.account;
    if (account.accountType !== AccountType.AWS) {
      throw new ModuleError('Only AWS accounts are supported in this module!', this.constructor.name);
    }

    // Validate the distribution can serve the domains it answers on.
    if (inputs.aliases?.length && !inputs.certificateArn) {
      throw new ModuleError('A CloudFront certificate is required to serve an alias!', this.constructor.name);
    }

    // Validate origins.
    const originIds = inputs.origins.map((o) => o.originId);
    const duplicateOriginId = originIds.find((id, index) => originIds.indexOf(id) !== index);
    if (duplicateOriginId) {
      throw new ModuleError(`Origin "${duplicateOriginId}" is declared more than once!`, this.constructor.name);
    }

    // Validate routes.
    const defaultRoutes = inputs.routes.filter((r) => !r.pathPattern);
    if (defaultRoutes.length !== 1) {
      throw new ModuleError('Exactly one route must have no pathPattern: the default route!', this.constructor.name);
    }
    const pathPatterns = inputs.routes.filter((r) => r.pathPattern).map((r) => r.pathPattern!);
    const duplicatePathPattern = pathPatterns.find((p, index) => pathPatterns.indexOf(p) !== index);
    if (duplicatePathPattern) {
      throw new ModuleError(`Path pattern "${duplicatePathPattern}" is routed more than once!`, this.constructor.name);
    }
    const unknownRoute = inputs.routes.find((r) => !originIds.includes(r.originId));
    if (unknownRoute) {
      throw new ModuleError(`Route names unknown origin "${unknownRoute.originId}"!`, this.constructor.name);
    }
    const unusedOriginId = originIds.find((id) => !inputs.routes.some((r) => r.originId === id));
    if (unusedOriginId) {
      throw new ModuleError(`Origin "${unusedOriginId}" is not used by any route!`, this.constructor.name);
    }
    const overCachingRoute = inputs.routes.find((r) => {
      const allowedMethods: readonly string[] = r.allowedMethods || ['GET', 'HEAD'];
      return (r.cachedMethods || ['GET', 'HEAD']).some((method) => !allowedMethods.includes(method));
    });
    if (overCachingRoute) {
      throw new ModuleError(
        `Route "${overCachingRoute.pathPattern || 'default'}" caches a method it does not allow!`,
        this.constructor.name,
      );
    }

    // Validate CloudFront Functions, those an origin's indexDocument creates among them.
    const { indexFunctions } = await this.registerMetadata(inputs);
    for (const { name, originId } of indexFunctions) {
      if (name.length > 64) {
        throw new ModuleError(
          `Function "${name}" of origin "${originId}" is over 64 characters!`,
          this.constructor.name,
        );
      }
      const ownViewerRequestRoute = inputs.routes.find(
        (r) => r.originId === originId && (r.functionAssociations || []).some((f) => f.eventType === 'viewer-request'),
      );
      if (ownViewerRequestRoute) {
        throw new ModuleError(
          `Route "${ownViewerRequestRoute.pathPattern || 'default'}" runs a viewer-request function, which origin "${originId}" needs for its indexDocument!`,
          this.constructor.name,
        );
      }
    }
    const functionNames = [...(inputs.functions || []).map((f) => f.name), ...indexFunctions.map((f) => f.name)];
    const duplicateFunctionName = functionNames.find((name, index) => functionNames.indexOf(name) !== index);
    if (duplicateFunctionName) {
      throw new ModuleError(`Function "${duplicateFunctionName}" is declared more than once!`, this.constructor.name);
    }
    for (const route of inputs.routes) {
      const unknownFunction = (route.functionAssociations || []).find((f) => !functionNames.includes(f.functionName));
      if (unknownFunction) {
        throw new ModuleError(`Route names unknown function "${unknownFunction.functionName}"!`, this.constructor.name);
      }
    }

    // Validate custom policies.
    for (const route of inputs.routes) {
      const references: [
        string,
        AwsCloudFrontServiceModuleRouteSchema['cachePolicy' | 'originRequestPolicy' | 'responseHeadersPolicy'],
        { name: string }[] | undefined,
      ][] = [
        ['cache', route.cachePolicy, inputs.cachePolicies],
        ['origin request', route.originRequestPolicy, inputs.originRequestPolicies],
        ['response headers', route.responseHeadersPolicy, inputs.responseHeadersPolicies],
      ];
      for (const [slot, reference, declaredPolicies] of references) {
        if (reference?.kind === 'custom' && !declaredPolicies?.some((p) => p.name === reference.name)) {
          throw new ModuleError(`Route names unknown ${slot} policy "${reference.name}"!`, this.constructor.name);
        }
      }
    }

    // Create a new distribution.
    const service = new AwsCloudFrontService(inputs.distributionName, account);

    // Add anchors.
    const cloudFrontAnchor = new AwsCloudFrontAnchor(
      'AwsCloudFrontAnchor',
      { awsAccountId: account.accountId, distributionName: inputs.distributionName },
      service,
    );
    service.addAnchor(cloudFrontAnchor);

    // Add an overlay for each origin's source.
    const overlays: (
      | AwsCloudFrontAlbOriginOverlay
      | AwsCloudFrontLambdaOriginOverlay
      | AwsCloudFrontS3OriginOverlay
    )[] = [];
    for (const origin of inputs.origins) {
      if (origin.indexDocument && !hasNodeName(origin.source, 'service')) {
        throw new ModuleError(
          `Origin "${origin.originId}" serves no bucket, so it takes no indexDocument!`,
          this.constructor.name,
        );
      }

      if (hasNodeName(origin.source, 'execution')) {
        const [matchingLambdaFunctionAnchor] = await origin.source.getAnchorsMatchingSchema(
          AwsLambdaFunctionAnchorSchema,
          [],
          { searchBoundaryMembers: false },
        );
        const { functionName } = matchingLambdaFunctionAnchor.getSchemaInstance().properties;

        // Validate the function can be served, from this distribution's account.
        const environment = origin.source.getParents()['environment'][0].to;
        const region = environment.getParents()['region'][0].to;
        if ((region.getParents()['account'][0].to as Account).accountId !== account.accountId) {
          throw new ModuleError(
            `Lambda function "${functionName}" is not in the distribution's account!`,
            this.constructor.name,
          );
        }

        // Validate a function is one origin of this distribution.
        if (
          overlays.some(
            (o) =>
              o instanceof AwsCloudFrontLambdaOriginOverlay &&
              o.anchors[1].getActual() === matchingLambdaFunctionAnchor.getActual(),
          )
        ) {
          throw new ModuleError(
            `Lambda function "${functionName}" is named by more than one origin!`,
            this.constructor.name,
          );
        }

        const overlayIdSuffix = StringUtility.deterministicHash([inputs.distributionName, origin.originId]);
        overlays.push(
          new AwsCloudFrontLambdaOriginOverlay(
            `aws-cloudfront-lambda-origin-overlay-${overlayIdSuffix.substring(0, 12)}`,
            { originId: origin.originId },
            [cloudFrontAnchor, matchingLambdaFunctionAnchor],
          ),
        );
        continue;
      }

      const [matchingAlbAnchor] = await origin.source.getAnchorsMatchingSchema(AwsEcsAlbAnchorSchema, [], {
        searchBoundaryMembers: false,
      });
      if (matchingAlbAnchor) {
        const { albName } = matchingAlbAnchor.getSchemaInstance().properties;
        if (origin.indexDocument) {
          throw new ModuleError(
            `Origin "${origin.originId}" serves no bucket, so it takes no indexDocument!`,
            this.constructor.name,
          );
        }

        // Validate an ALB is one origin of this distribution.
        if (
          overlays.some(
            (o) =>
              o instanceof AwsCloudFrontAlbOriginOverlay && o.anchors[1].getActual() === matchingAlbAnchor.getActual(),
          )
        ) {
          throw new ModuleError(`ALB "${albName}" is named by more than one origin!`, this.constructor.name);
        }

        const overlayIdSuffix = StringUtility.deterministicHash([inputs.distributionName, origin.originId]);
        overlays.push(
          new AwsCloudFrontAlbOriginOverlay(
            `aws-cloudfront-alb-origin-overlay-${overlayIdSuffix.substring(0, 12)}`,
            { originId: origin.originId },
            [cloudFrontAnchor, matchingAlbAnchor],
          ),
        );
        continue;
      }

      const [matchingSourceAnchor] = await origin.source.getAnchorsMatchingSchema(AwsS3StorageServiceAnchorSchema, [], {
        searchBoundaryMembers: false,
      });
      if (!matchingSourceAnchor) {
        throw new ModuleError(
          `Origin "${origin.originId}" is not an S3 storage bucket, an ALB or a Lambda function!`,
          this.constructor.name,
        );
      }
      const { bucketName } = matchingSourceAnchor.getSchemaInstance().properties;

      // Validate a bucket is one origin of this distribution.
      if (overlays.some((o) => o instanceof AwsCloudFrontS3OriginOverlay && o.properties.bucketName === bucketName)) {
        throw new ModuleError(`Bucket "${bucketName}" is named by more than one origin!`, this.constructor.name);
      }

      const overlayIdSuffix = StringUtility.deterministicHash([inputs.distributionName, bucketName]);
      overlays.push(
        new AwsCloudFrontS3OriginOverlay(
          `aws-cloudfront-s3-origin-overlay-${overlayIdSuffix.substring(0, 12)}`,
          { bucketName },
          [cloudFrontAnchor, matchingSourceAnchor],
        ),
      );
    }

    return [service, ...overlays];
  }

  /**
   * Resolves the account this distribution is created in.
   */
  override async registerMetadata(inputs: AwsCloudFrontServiceModuleSchema): Promise<{
    awsAccountId: string;
    indexFunctions: { code: string; name: string; originId: string }[];
  }> {
    // Serve a bucket's index document for a path naming a directory.
    const indexFunctions = inputs.origins
      .filter((origin) => origin.indexDocument)
      .map((origin) => ({
        code: [
          'function handler(event) {',
          '  var request = event.request;',
          "  if (request.uri.endsWith('/')) {",
          `    request.uri += ${JSON.stringify(origin.indexDocument)};`,
          "  } else if (!request.uri.split('/').pop().includes('.')) {",
          `    request.uri += ${JSON.stringify(`/${origin.indexDocument}`)};`,
          '  }',
          '  return request;',
          '}',
        ].join('\n'),
        name: `${inputs.distributionName}-${origin.originId}-index`,
        originId: origin.originId,
      }));

    return { awsAccountId: inputs.account.accountId, indexFunctions };
  }
}
