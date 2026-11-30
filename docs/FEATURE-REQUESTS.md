# Feature requests

What we mean to build. One entry per feature; delete it when it is built. A defect is in `OPEN-ITEMS.md`, not here.
A module lands with a schema-documented decision surface, anchors declared, single-responsibility actions, module tests
against the LocalStack or moto account module with snapshots, and one end-to-end run against real AWS.

**Octo is infrastructure you write, review and reason about as intent, from design to history, never as resources.**
Writing Terraform is how octo works, not what it is. Other infrastructure-as-code tools encapsulate too (a Terraform
module, a CDK construct), but only while you write: every plan, diff and history goes back to resources. Octo keeps the
meaning through the whole lifecycle, so a change reads as "a database was added to the orders service", the same for
everyone. The model graph is how that meaning is seen. It matters more with agents: they write more change than a
person can review as resources, and octo makes it reviewable as intent. Agreed 2026-11-17.

Modules are the tested building blocks of "how". Anything done in infrastructure today is fair game: if a team can set
it up by hand, a module can set it up as a custom-made, reviewed, reusable solution. When AI later operates on
infrastructure, it does not invent Terraform; it selects, composes, replaces and parameterizes these blocks. The catalog
is therefore the AI's action space: every module added is a new verified move it can make, so the breadth and
composability of the catalog is a direct investment in the AI product.

---

## 1. To do: migrate persisted state when a model kind is added or renamed

Splitting the overloaded `service` model into a richer, still small and fixed vocabulary (#2, #3, #4, and the `queue`,
`cache`, `gateway` and `identity` kinds that arrive with their first module) changes context strings
(`service=my-db,app=x` becomes `database=my-db,app=x`), which breaks persisted state. It needs a one-shot migration over
the committed `models.json` and `resources.json`, run before the first `generate` on the new vocabulary; design it with
the first split, not after. #96 (capture) also rewrites committed state: design the state-rewriting step once and use it
for both. Order: inside the v2 serialization window.

Why split at all: `Service` is documented as "third-party services hosted outside your infrastructure", but in practice
it holds DynamoDB (a database), ALB (a load balancer), S3 storage and S3 static websites. That muddies the review
surface ("added 1 service" says nothing), blocks decision-surface abstraction (a database exposes different knobs than a
load balancer), and weakens the vocabulary the model graph's readability depends on. Each new kind is an `AModel`
subclass in `packages/octo/src/models/<kind>/` (model and schema) with its own `NODE_NAME`, a child of `app` like
`Service`, registered in the diff and serialization machinery like the existing kinds. Module moves are renames and
schema-import updates; actions and resources are untouched, since resources never knew their model kind. The frontend
graph parser already falls back with a warning on an unknown node kind; add theme colors and levels for the new kinds.
The review summarizer gains precision for free ("added 1 database" against "added 1 service"). Keep the vocabulary
small: a kind is added only when its first module lands. `filesystem` stays "mountable" (EFS), distinct from `storage`
(object). `Service` stays, restored to its documented meaning: genuinely external third-party services octo does not
provision. A schema translation (#98) becomes load-bearing the day this lands, since the split is a breaking shape
change across every consumer of the old vocabulary.

## 2. To do: a `database` model kind

A stateful, query-addressed store. `aws-dynamodb-service` becomes `aws-dynamodb-database` and
`aws-dynamodb-global-service` its global variant; RDS and Aurora come later. After #1.

## 3. To do: a `loadbalancer` model kind

Traffic entry and distribution. `aws-ecs-alb-service` becomes `aws-alb-loadbalancer`. After #1.

## 4. To do: a `storage` model kind

Object storage. `aws-s3-storage-service` becomes `aws-s3-storage`; the static website stays a service-level variant or
becomes `aws-s3-static-website-storage`, to decide at design time. After #1.

## 5. To do: `aws-route53-dns`

A new `dns` capability on region or app (decide early: a model kind, a visible node, or an overlay, a relationship;
leaning model, since users think about domains). Hosted zones and record sets. Produces a `DnsZoneAnchor` consumed by
the https, loadbalancer and gateway modules. Extended for delegated DNS by #49.

## 6. To do: `aws-acm-https`

An overlay on `loadbalancer` or `gateway`: certificate request with DNS validation (consumes `DnsZoneAnchor`) and
listener attachment. Produces a `TlsCertificateAnchor`. After #5. It is also what closes the ALB's plain-HTTP hop from
CloudFront (`OPEN-ITEMS.md` item 4). Extended across accounts and regions by #50.

## 7. To do: `aws-kms`

An overlay or anchor provider: CMKs, aliases and key policies. Produces an `EncryptionKeyAnchor` consumed by database,
storage, queue and secrets modules ("encrypted with your key" as a decision-surface knob).

## 8. To do: `aws-ssh`

A capability on `server`: EC2 key pairs and/or an SSM Session Manager access profile (prefer SSM: no open port 22,
IAM-audited). Produces a `ShellAccessAnchor`, later consumed by on-demand capture (#69).

## 9. To do: `aws-sqs-queue`

A `queue` model kind (message transport: queues, topics, streams) arrives with its first module. Queues and DLQs,
subscriptions, and IAM policies wired to consuming executions through overlays. After #1.

## 10. To do: `aws-sns-queue`

Topics and subscriptions as a `queue`, with IAM policies wired to consuming executions through overlays. After #9 for
the kind. Also what carries an image-scan finding to someone (#88).

## 11. To do: `aws-msk-queue`

Managed Kafka, the "aws kafka" ask: recommend MSK before self-hosted Kafka (#20). Same model kind as #9, so consumers
can later swap modules (the octo wedge).

## 12. To do: `aws-firehose-queue`

Delivery streams, producing into `storage` and ELK targets. Pairs with the observability modules (#28).

## 13. To do: `aws-codebuild-cicd`

A `pipeline` (the model exists): finally gives `Pipeline.instructionSet` meaning, with build projects and source hooks.
This is app CI/CD provisioning, distinct from octo's own run history (#83), which records octo's applies.

The build sandbox octo once kept for this (`quadnix/build-sandbox/node`, from `resources/images/`, 2023, removed
2026-11-21 because nothing built or read it; its versions are long out of support, so rebuild on current ones): Docker
in Docker (`docker:stable-dind`) with make, node with npm and yarn, g++ (for `node-gyp`), docker-compose, Python with
pip, and the AWS CLI installed by pip into `/root/.local/bin` (exported as `$AWS`). It built node apps and their images
inside CI; CodeBuild's own images may make it unnecessary.

## 14. To do: `aws-codepipeline-cicd`

Pipeline stages for the `pipeline` model. After #13.

## 15. To do: `aws-elasticache-cache`

A `cache` model kind (volatile keyed store) arrives with this module: Redis replication groups, subnet groups and an
auth token (consumes `EncryptionKeyAnchor`, #7). Produces a `CacheEndpointAnchor` for executions. A Lambda reaching it
needs #62.

## 16. To do: `aws-eks-environment`

The elephant: a full parallel to the ECS family (#16 to #19), scheduled as its own effort. Cluster, node groups or
Fargate profiles, IRSA. Unlocks Tilt (#23) and self-hosted stacks. An ECS to EKS migration is the flagship scenario of
the migration planner (#95).

## 17. To do: `aws-eks-server`

The server of the EKS family. After #16.

## 18. To do: `aws-eks-execution`

Executions as Kubernetes manifests through the Terraform kubernetes provider. After #16 and #17.

## 19. To do: `aws-eks-deployment`

The deployment of the EKS family; decide at design time whether `aws-deployment` is reused. After #16.

## 20. To do: `kafka-on-eks-queue`

Self-hosted Kafka for teams outgrowing MSK's constraints, a `queue`. Consumes the EKS anchors. Only after #11 and
#16 to #18.

## 21. To do: `krakend-gateway`

A `gateway` model kind (new, with this module): an API gateway as containers (consumes ECS or EKS server anchors) with a
loadbalancer in front; route config as module inputs. After compute settles (#16 to #18).

## 22. To do: `nginx-consul-registrator-stack`

A composite (`gateway` plus discovery overlays): the classic self-hosted service-discovery trio on ECS or EC2. It is the
exemplar of a multi-piece composite module, proving that modules can encode whole architectures, which is the "custom
solutions" thesis. After #21 and compute settling.

The gateway image octo once kept for it (`quadnix/nginx`, from `resources/images/`, 2023, removed 2026-11-21; its
versions are long out of support, so rebuild on current ones):

- Alpine, with nginx and consul-template (from Alpine's edge community repository). It ran the app through
  `npm run start:prod`, exposing port 61234, and took `IMAGE_NAME` as a build argument.
- consul-template renders the nginx config from Consul, scoped by the environment variables `APP_NAME`, `REGION_ID` and
  `ENVIRONMENT_NAME`:
  - each key under the KV prefix `dns-mappings/<app>/<region>/<environment>` is one service;
  - its upstream is every instance of the Consul service `<app>-<environment>-<key>`;
  - its server block comes from the JSON at `dns-mappings/<app>/<environment>/<key>`: `aliases` is the `server_name`,
    and `with_basic: true` turns on a plain proxy on port 80. The template reads the region in the list path but not in
    the config path, which looks like a bug to fix in the rebuild.
- Fixed server blocks around the rendered ones: `www.<domain>` redirects 301 to `<domain>`; a request to a bare IP
  address answers 404; port 8080 answers 200 to any request, as the health check.
- nginx runs as user `nginx`, one worker process, 1024 connections, `server_names_hash_bucket_size` 512 (long alias
  lists), pid at `/run/nginx/nginx.pid`.

## 23. To do: `tilt-on-eks`

A dev-environment capability, the motivating example: your local dev loop running in the cluster. Provisions a dev
namespace, registry access (consumes the ECR image anchors), an RBAC-scoped kubeconfig, and emits Tiltfile scaffolding
for the user's repo. Novelty: the module's output is partly developer-machine config, not only cloud resources, a new
module output type to design deliberately. After #16 to #18; it is the demo that sells EKS.

## 24. To do: `opa-policy`

An overlay: OPA sidecar or admission (on EKS) or OPA as the authorizer for gateways, with policy bundles from the
user's repo. Also a candidate internal consumer: compliance rules (#87) could compile to OPA policies, so keep the door
open. Independent of the other modules.

## 25. To do: `keycloak-identity`

An `identity` model kind (new, with this module): Keycloak on ECS or EKS, a `database` dependency, and realm and client
provisioning. Produces an `OidcProviderAnchor` consumed by gateways and ALB auth rules, composing with the "auth in
front of everything" feed example (#80). Independent of Tilt.

## 26. To do: `datadog-observability`

An overlay on servers and executions. Observability modules install and wire the user's chosen stack into their
infrastructure; octo does not ingest telemetry itself. Agent sidecars or daemonsets, the API key from secrets (consumes
a
`SecretRefAnchor`: depends on managed secrets, #81, or a user-provided SSM reference in v1), and unified tags matching
octo's context tags, which makes Datadog dashboards graph-addressable. After the anchor contracts of #5 to #15 are
stable; first of the three.

## 27. To do: `newrelic-observability`

An overlay of the same shape as #26; the second implementation proves the observability anchor contract is real. After
#26.

## 28. To do: `elk-stack`

A composite (`database`-ish OpenSearch, a `queue` firehose and dashboards): self-hosted or managed OpenSearch plus
ingestion (from #12) and Kibana behind identity and loadbalancer anchors. Also the natural artifact store for the log
features (#71). The largest composite, so last of the observability modules, after #27.

## 29. To do: Quadnix's own backends on API Gateways behind CloudFront

Added 2026-10-06 from deciding how octo's own backends deploy; #29 to #64 are everything octo could build that came up,
whether or not those backends use it. This entry is where `octo-backend` and `quadnix-commons` are headed, decided
2026-10-05 and revised 2026-10-06. The pieces it needs are marked **(target)** in their own entries, to build one at a
time, each moving those backends a step toward this design; the rest are demand-driven. They go live first on a $0
design (CloudFront and function URLs, nothing billed by the hour), built from what octo already has, and move here one
piece at a time, so the change of infrastructure under a live product is itself exercised. After octo's own backends are
live on the $0 design. The facts below were checked against AWS documentation in October 2026 unless marked unverified.

A request pays for itself; nothing runs while idle. No ALB, NAT gateway, Fargate task or anything else billed by the
hour.

```mermaid
graph LR
    subgraph backend["Backend AWS account (one per environment)"]
        cf[CloudFront<br>api domain] -- " origin mTLS " --> bgw[REST API Gateway<br>per shard]
        bgw -- " /account/* " --> a[Lambda: account]
        bgw -- " /state/* " --> s[Lambda: state]
        a & s --> bddb[(DynamoDB)]
        s --> s3[(S3: state files)]
    end
    subgraph commons["Commons AWS account (one per environment)"]
        gw[REST API Gateway<br>IAM, backend account only]
        gw -- " /authentication/* " --> l1[Lambda: authentication] --> ses[SES]
        gw -- " /authorization/* " --> l2[Lambda: authorization]
        gw -- " /billing/* " --> l3[Lambda: billing]
        l1 & l2 & l3 --> cddb[(DynamoDB)]
    end
    cli[octo CLI / web app] --> cf
    a & s -- " signed requests (IAM) " --> gw
```

No function has a URL: each gateway is the only way into its functions. QA and prod run the same design, so QA tests
what prod runs.

**The organization, decided 2026-10-05.** Quadnix is one AWS organization with consolidated billing, created by hand.
The root account holds the organization and `quadnix.com`'s DNS (NS, MX), and delegates one subdomain per product
(`octo.quadnix.com`, `bodhi.quadnix.com`, and deeper ones like `chat.bodhi.quadnix.com`). Each product has one account
per environment (`qa`, `prod`), which keeps AWS limits and security apart. One octo project describes a whole product:
its app holds every environment's account. Commons is a product of its own, internal, in its own accounts. Commons will
later host the shared systems that relay data between products (Redis, Kafka or other event systems, perhaps Temporal,
#56); SES may become an endpoint of commons that products call. Neither is planned yet.

**Two octo projects.** `octo-backend` runs behind CloudFront. `quadnix-commons` is called only by other products'
services. Two octo projects cannot reference each other, so each side names the other by a literal: commons admits the
backend's account id, and the backend is configured with commons' URL.

**Commons authenticates no caller today.** None of its three services registers a guard, so the gateway's IAM check is
its only protection.

**How requests are protected, decided 2026-10-06** (replaces the 2026-10-05 ruling, which had CloudFront in front of
function URLs). Every hop refuses anything that is not from its one caller, with no shared secret, and nothing is billed
by the hour:

- **Backend:** CloudFront presents a client certificate to the shard's REST gateway (origin mTLS, CloudFront since
  2026-01, #34). The gateway checks it against a truststore in S3, on its custom domain, and its default `execute-api`
  URL is turned off, or anyone could skip the check. The certificate comes from a CA of our own, imported into ACM
  (free); an ACM public certificate cannot be used, and AWS Private CA costs $50-400 a month.
- **Commons:** a public REST gateway with IAM auth, and a resource policy admitting only the backend account. The
  backend
  signs every request with its function's role (SigV4, one axios interceptor), so commons' code sees a plain HTTP call.
- **Each function** has no URL (#39), and its resource policy lets only its gateway invoke it.

Why this and not the alternatives:

- **Why a gateway behind CloudFront at all.** WebSockets, later: a function URL cannot hold one, and an API Gateway
  WebSocket API can (#32). CloudFront carries a WebSocket to its origin but never sees the messages, so it cannot turn
  them into calls. A shard gateway also gives each shard a regional endpoint of its own, which a WebSocket client may
  connect to directly.
- **Why CloudFront in front of the gateways.** Any edge takes the request, and a CloudFront Function routes it to the
  right shard (#36). Use `PriceClass_All`: `PriceClass_100` serves only North America and Europe, so an Indian user
  lands
  in Europe.
- **Not CloudFront with an origin access control.** It cannot sign for API Gateway, which supports only S3, Lambda
  function URLs and two media services. Lambda@Edge could sign with a role, but it is billed on every request, floods
  included, and cannot read a body over 1 MB.
- **No secret header.** Origin mTLS replaces it.
- **CloudFront cannot front commons.** An origin access control would re-sign every request as CloudFront, so commons
  would never see the backend's signature.
- **REST, not HTTP API.** Only REST has a resource policy (to admit another account), a private mode, WAF, and mTLS for
  this; HTTP API is $1 per million against $3.50.
- **Not private yet.** A private gateway is reachable only through an `execute-api` endpoint in the caller's VPC: the
  backend's functions would move into a VPC and pay about $7 a month per AZ for that endpoint, plus endpoints or NAT for
  everything else they call. CloudFront cannot reach a private gateway at all: its VPC origins are ALBs, NLBs and EC2
  only (#63, #64).
- **Not a Lambda invoke.** The backend calling commons through the Lambda API would make the call look like a Lambda
  call
  in code, and change again on a move to servers.
- **Not QA on function URLs and prod on gateways.** QA would stop testing prod's limits.

**What a flood costs.** Requests a gateway refuses (failed authorization, no matching route, throttled) are not billed.
A refused mTLS handshake fails before any request exists, so is expected not to be (unverified). CloudFront bills every
request it receives (about $1 per million, plus $0.10 for a CloudFront Function); that is the one exposure left. Gateway
throttling and reserved concurrency on each function cap the rest. CloudFront's flat-rate plans remove it (no overage,
attacks included, WAF bundled), but Terraform cannot select them yet (#35); adopt one when it can. Until then, a Budgets
alert in every account (#52). WAF alone does not lower the bill: CloudFront still bills what WAF blocks, and WAF adds
about $5 a month, $1 per rule and $0.60 per million.

**Shards, decided 2026-10-05.** One shard to start. When a product has more than one, a CloudFront Function picks the
origin per request (`cf.updateRequestOrigin()`, viewer request only, with a KeyValueStore mapping organization to shard
gateway, #36). An organization moves between shards without its URLs changing; no shard prefix appears in any URL or id.
Not yet checked: how routes without an organization id (login, sign-up, `/account/*`) pick a shard, and KeyValueStore's
size limit against the number of organizations.

**A NestJS app runs on Lambda unchanged.** Each Dockerfile adds AWS's Lambda Web Adapter
(`COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:<version> /lambda-adapter /opt/extensions/lambda-adapter`). It
turns each REST gateway event into a plain HTTP request to the app's own port. `main.ts` and docker-compose do not
change. WebSocket events are the exception: the adapter does not translate them and POSTs them raw to `/events` (#32).

**Limits.**

- **Uploads: about 4.5 MB per request**, in any design. Lambda caps a buffered invocation at 6 MB and binary bodies
  arrive base64-encoded; the gateway's own 10 MB cap (hard) never comes into play. State files no longer pass through
  it: the state service signs S3 URLs both ways, and holds each app to its own limits (by default 20 MB a file, 1000
  files a write, 100 MB in all).
- **Downloads past 6 MB need streaming.** REST gateways stream Lambda responses since 2025-11, for up to 15 minutes
  (5 minutes idle), past 10 MB but throttled to 2 MB/s beyond the first 10 MB. Unproven: one older source says Lambda
  proxy integrations cannot stream.
- **Timeouts.** 29 s per buffered request by default; a regional or private gateway can be raised by a quota request,
  which may lower the account's throttle quota. A streamed response runs up to 15 minutes.
- **Cold starts.** A first request after a quiet period can take 5-8 s, since a state call wakes four functions in turn.

**Cost.** Idle is about $1 a month (Route 53 zone, ECR storage). Beyond the free tiers, roughly $12 per million public
API calls, because each state call is 5 invocations, plus about $1 per million at CloudFront and $3.50 per million at
each gateway a call passes.

## 30. To do: a REST API Gateway module (target)

A `service` with type `gateway`; three API types, three module families (#30, #31, #32). REST (v1) costs $3.50 per
million calls, nothing idle.

- Lambda proxy integration: the gateway invokes a function through the Lambda API, so the function needs no URL (#39),
  and its resource policy admits only that gateway. The Lambda Web Adapter translates REST events, so a web app runs
  unchanged.
- IAM auth (SigV4), and a resource policy, which is how another account is admitted and how a private gateway names the
  endpoints it accepts (`aws:SourceVpce`). Only REST has a resource policy.
- Endpoint types: regional, edge-optimized, private. A private gateway has no public address and is reachable only
  through an `execute-api` interface endpoint in the caller's VPC, across accounts too (#41 prices it).
- Custom domain, base path mappings, and turning off the default `execute-api` URL. mTLS lives on the custom domain
  (truststore in S3), so the default URL left on lets anyone skip it.
- Response streaming from Lambda since 2025-11: up to 15 minutes, idle limit 5 minutes (regional, private) or 30 s
  (edge-optimized), past 10 MB but throttled to 2 MB/s beyond the first 10 MB. Unverified: one older source says Lambda
  proxy integrations cannot stream; prove it with a download over 10 MB.
- 29 s integration timeout by default; a quota request raises it for regional and private gateways, never
  edge-optimized, and may lower the account's throttle quota.
- Request payload 10 MB, hard. Behind it Lambda's own 6 MB applies first.
- Throttling per stage and method, and per client through usage plans and API keys. Requests that fail authorization,
  match no route or are throttled are not billed.
- WAF attachable (#38); response caching and request validation exist.
- A VPC link to an NLB or ALB, for when compute moves to servers: the gateway, its URL and its callers' signatures stay
  (#64).

Order: the first of the pieces of #29 to build, with #34 and #39.

## 31. To do: an HTTP API Gateway module

HTTP API (v2): $1 per million, a little faster, fewer features. IAM auth and JWT authorizers. No resource policy, so
another account's caller must first assume a role in the API's account; no private type; no WAF. The cheap default when
neither matters. Demand-driven.

## 32. To do: a WebSocket API Gateway module

The only way to serve WebSockets on Lambda: a function cannot hold a connection, and CloudFront only carries one.

- Routes by a field of the message (route selection expression, e.g. `$request.body.action`), plus `$connect`,
  `$disconnect` and `$default`. Each message is one Lambda invocation.
- Auth happens once, by an authorizer on `$connect`; clients reaching it directly cannot carry mTLS. Unverified: whether
  WebSocket APIs support mTLS at all (believed not).
- The backend pushes to a client through the `@connections/{id}` API, which needs `execute-api:ManageConnections`; the
  user-to-connection map is the app's, in a table the module could provision.
- About $1 per million messages and $0.25 per million connection-minutes; nothing idle.
- **Quirk for the app:** the Lambda Web Adapter does not translate WebSocket events (its `lambda_http` build leaves out
  `apigw_websockets`). It POSTs each event raw to `AWS_LWA_PASS_THROUGH_PATH` (`/events`), so the app dispatches on
  `routeKey` in an ordinary controller; NestJS's `@WebSocketGateway` does not apply, and local development needs a shim
  that plays the gateway. Module documentation should say so.

Demand-driven; after #30.

## 33. To do: API Gateway as a CloudFront origin kind (target)

Extends `aws-cloudfront-service`. Origin access control supports S3, Lambda function URLs, MediaStore and MediaPackage
v2 only, never API Gateway. It re-signs every request as CloudFront, so it must never front a service that checks who
its caller is. A function URL behind it makes clients send the body's SHA-256 as `x-amz-content-sha256` on `POST` and
`PUT`. After #30; with #34.

## 34. To do: CloudFront origin mTLS (target)

CloudFront presents a client certificate from ACM to API Gateway and ALB origins (since 2026-01): issued by AWS Private
CA ($50-400 a month) or by a CA of your own imported into ACM (free), never an ACM public certificate. Unverified:
Terraform provider support. If the module makes the CA with Terraform's `tls` provider, the CA's private key lands in
Terraform state. Also closes `OPEN-ITEMS.md` item 4's first gap for an ALB origin (ALBs accept origin mTLS since
2026-01,
once the ALB has an HTTPS listener, #6). After #33 for a gateway origin.

## 35. To do: CloudFront flat-rate pricing plans

Free, Pro ($15), Business ($200), Premium ($1,000) a month, bundling WAF, DDoS protection, Route 53 and more, with no
overage charges: attacks and requests WAF blocks never count, and traffic past the allowance is served more slowly
instead of billed. AWS added the API in 2026-09; the Terraform provider cannot select them yet. Add when it can.
Pay-as-you-go bills every request, about $1 per million in the US and Europe.

## 36. To do: CloudFront KeyValueStore origin routing

CloudFront Functions exist; the KeyValueStore does not. A function switches origin per request with
`cf.updateRequestOrigin()` (runtime 2.0, viewer request only), reading a KeyValueStore: the tenant-to-shard routing
pattern ($0.10 per million, sub-millisecond, no network calls, no AWS credentials, no request body). Unverified:
KeyValueStore's size limit. Functions run on the WebSocket upgrade request only, never on messages. After #33.

## 37. To do: CloudFront Lambda@Edge for a route's own error page

Lambda@Edge can call the network, sign requests with its role and change origins, but is billed on every request (floods
included) and sees at most 1 MB of body. It is what gives one route an error page of its own: on the origin response it
sees the status, which a CloudFront Function cannot, so a site's missing page can answer its own `404.html` while the
API's routes keep theirs (the web app's docs route today answers S3's `403` XML).

## 38. To do: a WAF web ACL for CloudFront, REST gateways and ALBs

About $5 a month, $1 per rule, $0.60 per million requests. Rate rules and header checks. It does not lower CloudFront's
bill: blocked requests are still billed there. `AwsCloudFrontServiceModule` states "no WAF" as a `@limit`.

## 39. To do: a Lambda execution with no function URL (target)

Extends the Lambda execution: invoked only by a gateway that its resource policy names (#30). A function URL refuses a
bad signature before invoking, so a flood of unsigned calls is not billed (third-party source, consistent with how
Lambda bills). In a VPC, a function never gets a public IP, even in a public subnet: every AWS service it calls needs an
endpoint, and everything else needs NAT (#41). Its image is still pulled by the Lambda service, never through the VPC,
so it needs no ECR endpoint. After #30.

## 40. To do: VPC gateway endpoints for S3 and DynamoDB

Free. Private networking is billed by the hour everywhere else, which is why the backends do without it for now (#29).

## 41. To do: VPC interface endpoints (PrivateLink)

About $7 a month per AZ each, for every other service a VPC must reach privately (`execute-api`, SES, SQS, SNS,
EventBridge, STS, Secrets Manager, KMS, Lambda). Endpoint policies restrict what passes. PrivateLink always ends in a
VPC: something with no VPC cannot use it. A NAT gateway (about $32 a month per AZ, plus data) is the only way out to
non-AWS addresses.

## 42. To do: VPC peering

No hourly charge, data only, no transitive routing.

## 43. To do: Transit Gateway

About $36 a month per attachment.

## 44. To do: VPC Lattice

Billed per service per hour.

## 45. To do: PrivateLink endpoint services

An endpoint service fronted by an NLB, to reach a service across VPCs.

## 46. To do: Route 53 private hosted zones

They change what a name resolves to inside a VPC; they do not make a public service private. After #5.

## 47. To do: AWS Organizations modules

Member accounts, organizational units, service control policies and consolidated billing. Ours is made by hand for now.

## 48. To do: several accounts in one app (target)

One account per environment under a product's app. The account modules take credentials and never assume a role into a
member account (`OrganizationAccountAccessRole`); no e2e builds two accounts in one app.

## 49. To do: delegated DNS (target)

The root zone in one account, a product's subdomain zone in another, joined by an NS record in the root zone, which
crosses projects and so is a literal. Extends `aws-route53-dns`. After #5.

## 50. To do: certificates across accounts and regions (target)

CloudFront's must be in `us-east-1`; a regional gateway's custom domain takes one in its own region; DNS validation
records may have to go into a zone in another account. Extends `aws-acm-https`. The first release of the backends
requests its certificate by hand, in the backend account, validated in the zone in the management account. After #6.

## 51. To do: an SES sending domain

Domain identity, DKIM and MAIL FROM records in the zone. Leaving the SES sandbox is a request to AWS by hand. Commons
has production access, so it sends to any address. After #5.

## 52. To do: AWS Budgets alerts

One per account, the early warning for a flood that costs money.

## 53. To do: EventBridge buses that admit other accounts

For events between products, e.g. a customer deletion one product publishes and others consume. No VPC, nothing idle.

## 54. To do: SNS topics and SQS queues that admit other accounts

Resource policies naming other accounts by literal, for events between products. Extends `aws-sqs-queue` and
`aws-sns-queue`. After #9 and #10.

## 55. To do: presigned S3 URLs

Clients upload and download objects directly, past every Lambda and gateway limit. The app signs them; the module side
is the function's grant on the bucket and, for browsers, the bucket's CORS rules. S3 has not billed requests refused
with a 403 from outside the account or organization since 2024.

## 56. To do: Temporal

A candidate for commons' shared systems, alongside Redis (#15) and Kafka (#11).

## 57. To do: more regions and data residency

Not a step: it records how the backends grow, so nothing built now blocks it. Lambda, tables, buckets and function URLs
are regional; CloudFront and IAM are global. Residency means a full stack per region and one home region per
organization, with a small global directory (`hash(email)` and `organizationId` to region, nothing personal) as a
DynamoDB global table. An idle region costs about $0. The backends' coding standards keep this open: partition keys lead
with the organization or account, no personal data goes in a global table, region is configuration, and org-scoped paths
carry `organizationId`.

## 58. To do: Lambda code as a zip

The Lambda family runs container images only (see `AwsLambdaExecutionModule`): the backend is images, and an image keeps
a deployment portable between ECS and Lambda. We do not need zip, but users will, so it gets built. What it takes:

- **The hard part is getting the zip to terraform.** Terragrunt runs from a cache directory and the generated `.octo-tf`
  is committed, so neither a relative nor an absolute path in the HCL works on every machine. The likely fix mirrors
  `EcrImageTag`: an external resource that, at apply, zips a directory relative to the project root, uploads it to S3,
  and outputs its key and hash. The function references it, so the code always exists before the function.
- **Which bucket holds the archives** is a decision of its own: one passed in, or one per serverless region.
- **The deployment** gets a third code kind, `{ kind: 'zip', directory, handler, runtime }`, likely renaming `image` to
  `code`. ECS executions reject it at generate.
- **`LambdaFunction`** gets a zip branch: `package_type = "Zip"`, `handler`, `runtime`, `s3_bucket`, `s3_key`,
  `source_code_hash` in place of `image_uri` and `image_config`. `command` means nothing for a zip, so the Lambda
  execution rejects it.
- **Bundling stays the user's job**, as the Dockerfile is today: octo zips the directory as it is.
- **Switching a function between image and zip replaces it under the same name** (`package_type` is force-new), and its
  resource policy goes with it: the `LambdaFunctionPermission`s and `LambdaFunctionCloudFrontPermission`s other apps'
  folders gave it are lost, and their Terraform sees nothing change. Re-apply them, or rename the function on a switch.
- **Check the state size.** Whatever carries the zip must not put its content into terraform state: a state file is held
  to 20 MB by default. A resource like `aws_s3_object` with inline `content_base64` would store the whole archive in
  state; an upload done by the external resource's action stores only the key and hash. Measure the state of a real zip
  function before calling it done.

## 59. To do: Lambda provisioned concurrency

Not built; nothing here needs it, since a new version is a new deployment and execution, side by side, and traffic moves
by repointing the CloudFront origin. (Reserved concurrency is built.)

## 60. To do: Lambda aliases and versions

Not built, for the same reason as #59.

## 61. To do: Lambda layers

Not built, for the same reason as #59.

## 62. To do: a Lambda in a VPC, and so Redis

ElastiCache (#15) lives in a VPC, and a Lambda in a VPC needs a NAT gateway to reach the internet, which is billed
hourly. The backend uses DynamoDB only. A VPC Lambda needs the execution to take subnets and security groups, which the
serverless subnet does not carry. After #41.

## 63. To do: a private commons gateway

Make commons' gateway private once its cost is worth paying: the backend's functions move into a VPC with an
`execute-api` endpoint (about $7 a month per AZ), the gateway's policy admits only that endpoint, and the backend needs
endpoints or NAT for anything else it calls beyond S3 and DynamoDB (free gateway endpoints, #40). Commons' functions
stay outside any VPC. After #30, #41 and #62.

## 64. To do: move the backends off Lambda

Price is rarely the reason; the crossover is about 30-50M API calls a month per region. Latency per hop, cold starts at
the tail, websockets, or a relational database are likelier triggers. Application code and data do not change. In octo
it is a change of modules under the same intent graph. Commons' gateway stays: it becomes private and reaches an
internal ALB through a VPC link, and the backend keeps calling the same URL with the same signature. The backend's
CloudFront reaches its ALB as a VPC origin; its gateway stays public behind origin mTLS until servers bring an ALB
anyway, since CloudFront cannot reach a private gateway. Keep the `app-e2e` suites running against concurrent servers
(docker-compose), so code that is only safe one-request-per-instance stays visible while production runs on Lambda.
After #63.

## 65. To do: the actuation plane (the operator)

A service holding a bot identity that edits the model code in the user's repository, runs octo's commands, and records
every run. Change classes a policy pre-approves, such as a flag's percentage ramp, commit and apply on their own;
everything else becomes a proposal for review. Long, multi-step changes run on a durable workflow engine.

None of the platform features (#65 to #94) is an octo-hosted runtime the user's traffic passes through. Real teams reach
every one of these outcomes today by changing their own infrastructure: a canary is weighted target groups on a load
balancer, a nightly shutdown is a scheduled scale to zero. What no tool has is an understanding of the infrastructure
good enough to apply the pattern for them. Octo has the intent graph, so each feature is an industry pattern a module
codes into the user's own resources. Three rules follow for every feature in this range:

1. It is realized as model-graph changes that modules compile into the user's own resources.
2. A change octo makes on its own goes through the same commit, generate, apply, commit pipeline as a person's: the same
   diff, the same review, the same record.
3. It is optional. An app that does not use a plane does not get the features built on it.

Each platform feature is a definition, not a design; each needs its own design when it is scheduled.

## 66. To do: the telemetry plane

AWS's own signals (load balancer and gateway access logs, CloudWatch metrics, X-Ray), queried on demand and joined to
the intent graph through the tags octo already writes. No mesh, no time-series store, no ingestion pipeline. The join
from a context to the cloud resources it produced is the product: nobody else can organize CloudWatch by intent. A mesh
is a later step, only if AWS's primitives run out.

## 67. To do: the domain event stream

An organization's append-only record of what happened: a run started or finished, a flag changed, a rollout advanced, a
secret rotated, a threshold was crossed, a member joined. Written by the backend's services and by the operator (#65),
so it is buildable before any telemetry exists.

## 68. To do: continuous profiling

Any server provisioned through octo produces profiling artifacts without the team building a pipeline. A `diagnostics`
capability overlay on `server` and `deployment` modules: an agent sidecar (Pyroscope or Parca style, or language
agents) enabled by a module input, flame graphs always available at low sampling overhead. The per-language agent
matrix is real work (start with Node.js and the JVM).

## 69. To do: on-demand capture of heap dumps and profiles

A heap dump, memory snapshot or CPU profile triggered per execution. The trigger is an actuation-plane action: a person
asks, the operator runs the capture (an SSM command through the `ShellAccessAnchor` of #8), and the artifact lands in a
module-provisioned S3 diagnostics bucket with a retention policy. Artifacts are keyed by context string, so the platform
UI lists them on the node's inspector and the frontend's flame graph viewer reads them from the bucket through the
backend. Composes with debug routing (#72): route one request to a debug-enabled execution and capture everything about
it. Flags: captures on production pods need the same authorization story as debug routing; heap dumps contain user data,
so the bucket must be encrypted (`EncryptionKeyAnchor`, #7) with tight IAM and retention. After #8, #65 and #68.

## 70. To do: the request-correlation convention

A request id injected at the entry point (loadbalancer and gateway modules add the header; server modules inject env
config for structured logging), enforced by the modules. Cheap, and should be baked into every module from day one,
because retrofitting it is painful. It is the prerequisite of log-expectation learning (#71): without correlation,
nothing above it works. Do it immediately, as a convention rather than a system.

## 71. To do: AI log-expectation learning

"This request should produce these logs": the AI learns, per request route, the expected log signature by observing
successful requests; when a request fails or stalls, the missing or extra log lines localize the failure before a human
reads anything. Auto-adapts as paths and logs evolve. Each step is independently useful:

1. **Log template mining:** cluster raw lines into templates (Drain-style algorithm, well-trodden prior art) over the
   telemetry plane's log access. Output: template ids per service.
2. **Route fingerprints:** for observed-successful requests (join by correlation id), learn the set or partial order of
   template ids per route and variant (the "different use cases" the owner described). Store fingerprints keyed by
   route and commit id, in a new fingerprint store in the backend.
3. **Divergence detection:** an incomplete request has its trail diffed against the fingerprint: "expected
   `payment.charge` log after `cart.validate`; missing, failure likely between X and Y (contexts ...)". Surfaced in the
   UI on the flow view and fed to the AI assistant as a diagnosis prior.
4. **Drift adaptation:** fingerprints are versioned by commit; new paths and log changes after a deploy re-learn
   automatically (a grace window after each apply before divergence alerts arm).

Flags: logs contain PII, so template mining must run on the user's side of the boundary or under explicit opt-in with
masking; log-scan cost must be bounded (sample successful requests, don't read everything). Far downstream. After #66,
#67 (deploy markers) and #70.

## 72. To do: traffic-split flags

A model node or overlay between two executions (working name `TrafficSplit`), which a module compiles into ALB weighted
target groups and listener rules. Traffic splitting is ALB weighted target groups and listener rules: percentage
splits, header and path routing and sticky sessions are all AWS-native, which covers canaries, debug-request routing and
capped trace sampling without a mesh. A flag flip is an intent change, a commit with a model diff, reviewed and recorded
like any other. A percentage change rides the operator's pre-approved lane, a commit and an apply taking minutes, which
keeps the generated Terraform free of drift. Targeting rules on the same node give the marquee cases: a header match
routes one request to a debug-enabled execution (#69), and N % of traffic goes to a trace-enabled execution, for capped
full-trace sampling. Flag: routing real traffic to a server that can be paused at a breakpoint, holding production data,
needs an answer to who may do it before it ships. A flag that changes in under a minute needs something evaluating it at
runtime, which is #74. After #65 and #73.

## 73. To do: the operator's first end-to-end proof, an environment-variable flag

The flag is a model property, an execution's `environmentVariables`; changing it is an ordinary change through the
operator, and nothing is new in the model. The smallest end-to-end proof of the actuation plane: a flag changed,
committed, applied and recorded. The keystone of the whole platform range. After #65 and #67.

## 74. To do: live config

Configuration an app reads at runtime and reloads without a deploy or a new image, such as AWS AppConfig or SSM
Parameter Store read by the running process. The module creates the store, grants the execution read, and hands the app
where to read it; a change is still an intent change, reviewed and recorded, that takes effect without restarting
anything. Asked for 2026-11-10, after commons baked `NODE_ENV` into every image.

## 75. To do: rules, timers and events

One automation engine. A timer is a trigger in time; an event is a trigger on a condition, a metric condition over the
telemetry plane or a CloudWatch alarm forwarded in. Either fires a rule, which makes one intent change or runs a
durable workflow through the operator:

- **Progressive rollout:** raise a `TrafficSplit`'s percentage, wait, check an error guard, then advance or roll back.
- **Scheduled release:** apply a prepared intent change at a set time.
- **Nightly scale-down:** a scheduled move between two variants of the whole app's intent, beyond per-service
  autoscaling because it acts on the entire graph (needs #76).

After #65, #66 and #72.

## 76. To do: a stoppable subset in the model

Shutting a whole app down needs a model-level notion of a stoppable subset: what scales to zero, what is destroyed, what
must persist (a data store cannot be recycled nightly). A vocabulary addition, with #1.

## 77. To do: declared flows

The infrastructure seen by traffic: the routes exposed to users and the services each touches. Declared flows need no
telemetry: entry points come from the resource graph (load balancers, gateways), service-to-service intent from overlays
and anchors. A flow graph is one more graph derived from state. The paths a change adds are the model diff applied to
the flow graph, priced by #84.

## 78. To do: observed flows

The declared flow graph (#77) decorated with the telemetry plane's latency, error rate and volume at each hop, and,
after
a change, the measured before and after. A latency measured before and after: yes; predicting the latency of a path not
yet deployed is research, and not promised. After #66 and #77.

## 79. To do: the change feed

The domain event stream (#67) as everyone's record of how the infrastructure is changing: what changed, which
environment updated, which flag was set, what launched. Notifications are subscriptions to it. Needs no telemetry.

## 80. To do: impact analysis

Graph reachability from a change's nodes to the modules and teams that depend on them annotates a feed entry with what
it may affect: auth added in front of every Redis warns every team whose servers call one. The first cut is direct
dependents; only an intent graph can answer it. After #79.

## 81. To do: managed secrets

Secret values octo keeps for the user (a Datadog API key, a third party's credentials) so a team does not stand up
secret storage of its own. A secrets service in the backend: KMS envelope encryption, versioned, write-only (a value is
never read back; only its metadata and its audit), every access on the event stream. Modules consume references; at
apply octo injects ARNs or values into task definitions or SSM in the user's account. Related to `OPEN-ITEMS.md` item 3:
a secret marked in one folder never leaving it. Flag: never hold a customer's long-lived AWS IAM keys; push assume-role
and OIDC federation instead, since holding the keys multiplies a breach's reach for little gain. Runs in parallel with
the platform features, after a security review.

## 82. To do: logs and metrics by intent

Infrastructure-level observability, CloudWatch organized by the intent graph. Not a competitor to application
monitoring: octo re-keys AWS's platform rather than replacing it. A node or a flow resolves through the telemetry
plane's join to its log groups (tail, search) and its metrics, queried on demand and cached. No ingestion, no
time-series store. A cheap first step: the resource fields octo already records that name a console page become links to
it. After #66.

## 83. To do: run history

A record of runs, not a runner: Terraform still deploys. Infrastructure runs (primary) are the operator's history, each
run's plan, apply, diff and log, and fall out of the actuation plane (#65). Application pipelines (secondary): GitHub
Actions or CodeBuild runs, read only and linked, as context for the feed and the AI.

## 84. To do: projected cost

Cost wherever a decision is made, since other features feed on it. Static analysis of the generated Terraform against a
pricing catalog (Infracost is prior art, and runs over Terraform, which octo writes). It belongs on every change's
review: this change adds $140 a month. Static and cheap; tag discipline comes first.

## 85. To do: actual cost

AWS Cost Explorer and the Cost and Usage Report, mapped back through the tags octo writes to a cost per model node,
module and environment. After #84.

## 86. To do: cost per flow

Through allocation heuristics; not promised early. After #77 and #85.

## 87. To do: security and compliance analysis

The infrastructure checked for its security posture and against a compliance regime ("is this HIPAA compliant?"). Kept
coarse until it is scheduled. The same shape as projected cost (#84): static analysis over the graphs. A framework
(HIPAA, SOC 2, CIS AWS) is a rule set evaluated against the model and resource graphs: encryption at rest on every
storage node, public subnets reaching data stores, audit logging on, only BAA-eligible services. Findings are keyed by
context, and each links to the industry-standard fix, which octo can code as a proposed intent change through the
operator. Lean on checkov- and tfsec-style engines over the generated Terraform, plus model-level rules those tools
cannot express; the rules could compile to `opa-policy` (#24). Open: which frameworks first; whether a finding blocks an
apply or only informs; drift checks at runtime or static analysis only. After the graphs and the generated Terraform are
stable inputs.

## 88. To do: image scanning with an alert

`EcrImage` hardcodes `scan_on_push: false`, and `AwsEcrImageModule` has no input for it. Scanning alone tells nobody:
ECR keeps the findings and sends an EventBridge event, and an image is scanned once at push unless Inspector's paid
enhanced scanning re-scans it as new vulnerabilities are published. The feature is an input to scan, plus an alert
carrying a finding to someone, such as an EventBridge rule to SNS (#10). Found in the security review of 2026-10-31.

## 89. To do: AI over the whole record

The consumer of everything above: state, events, telemetry, cost and findings, all keyed by context, which makes them
one joinable, grounded corpus. In order: questions answered over state; scheduled reports; commentary on anomalies
("errors on flow X rose after commit Y, which changed Z"); and suggestions that become proposals through the operator,
through review, never around it. The catalog is its action space. On top of all the platform features.

## 90. To do: designing infrastructure by editing intent

A person edits the intent graph directly, constrained by octo's typed vocabulary, and the edit becomes a proposal for
review that the operator carries out. Waits on a stable surface for proposing a change to a project's intent. After #65.

## 91. To do: a module that declares the role it runs under

A module may declare the AWS permissions it needs, and octo runs its actions and its apply under a role made from that
declaration instead of the user's own credentials. Declaring it is optional. A module that declares one is shown as
verified; one that does not, octo-mcp warns about before the agent uses it. Rahul's idea, 2026-11-25.

Why: a module is code running inside octo's process, so today a package depending on `@quadnix/octo` can read the AWS
credentials, the octo session `run_octo` hands the CLI as `OCTO_ENV_<key>`, any file the user can read, and the network;
Terraform applies with whatever the credentials allow, deleting included. CDK, Pulumi and Terraform providers all run
with the user's full rights too, so a declared role is something they do not offer.

Open: where a module declares its permissions (a docblock tag, its schema, or a policy file in its package); how octo
creates and assumes the role, and who may create roles; what "verified" means and who grants it (a declaration alone, or
a review of it); what octo-mcp's warning says, and when; and `generate`, which composes offline and needs no credentials
at all, so it could run module code in a child process without them.

## 92. To do: checks after a deploy

Rahul 2026-11-21 means to build checks that run at later stages of the lifecycle: a script after `apply`, probing a
database from the internet and expecting a timeout, health checks on every service a deploy replaced. CEL cannot run
them: it is pure (no network, no side effects), which is what lets octo type-check rules before anything runs. The way
found by the POC: a rule declares a probe that octo runs at its stage, and hands the probe's result to CEL as typed
variables (`probe.outcome == 'timeout'`). `stage` is reserved in the rule format for it; only `generate` is accepted
today.

## 93. To do: who may change which part of the app

Anyone who can take an app's lock can change all of it: one person may edit the tables, the functions and the network
alike. Which parts of the infrastructure a person may change is to be built on tags: the remote state provider refuses a
lock when a resource the run changes carries a tag the person's permissions do not cover. This is permission, not
concurrency, so it is not #94, which lets two runs hold separate locks. The design is to be discussed when this starts.

## 94. To do: lock part of the app

Two runs on unrelated parts of the graph could hold separate locks. Today one run locks the whole app, and the backend
could grant scoped locks but stores each commit as one snapshot of the whole app, so two scoped runs would each
overwrite
the other's change. Who may change which part is #93. What it would take:

- **Split state first**, in octo and the backend. Terraform state is already one file per module; `models.json`,
  `resources-actual.json` and `resources-old.json` are not. The backend would need a snapshot history and a lock per
  scope.
- **A scope from the graph.** Split `getBoundaryMembers()` into a write set (descendants, dependents) and a read set
  (ancestors); two runs may share a read set, never a write set.
- **Translate to folders.** What a run writes is per module, so map models to `moduleId`s through `InputService`. A
  deletion's scope is the union of the old and new write sets.
- **The cloud is not the graph.** Two disjoint scopes can still collide on a security group, a policy, or a quota.

## 95. To do: a migration planner

A separate product layer, deferred to a later version (vision Milestone 5); nothing in `packages/` implements it. A
planner takes a current model graph, a desired model graph, and user constraints (zero downtime, cost ceiling, blast
radius), and derives an ordered sequence of single-step octo changes plus the workflow steps between them. Execution is
driven by an external durable workflow engine such as Temporal. Humans approve at the gates the planner identifies; an
automatic safe-migration system without human gates is explicitly out of scope.

Octo's side of the seam, the only part that lands in this repository: execute each requested single-step change
accurately (the existing generate, validate, apply, commit lifecycle; no new execution machinery), and expose the
per-step diff to the planner as a stable interface. The artifact already exists and is already machine-readable
(`validate.mode.ts` plus the reporters in `octo-event-listeners`), so what is missing is a supported API surface over
it,
not the data behind it. Nothing else in octo is required, which is why the planner can be built as a separate layer
later
without holding up the catalog.

After #16 to #18 (EKS, for the flagship ECS to EKS migration) and #1 (substitution is expressed as swapping the module
behind a model kind, and "swap the database" is only a sentence once `database` is a kind). `why-octo.mdx` already
states the limit in its Swapping section (octo reports what will be created, replaced and destroyed, and does not yet
sequence the transition), so nothing needs walking back when this ships.

Exit criteria: a real migration (a database engine version upgrade with traffic shift) planned, reviewed and executed
end to end, with humans approving each gate and octo executing each step.

## 96. To do: capture, adopting infrastructure octo did not create

Not built, and not expressible. There is no `capture` command in `octo-build/src/commands/`, no Terraform `import` or
`moved` block generation for adoption in `terraform.service.ts`, and nothing in the octo.yaml schema that could name an
existing resource: its top-level keys are `env`, `extends`, `hooks`, `imports`, `modules`, `rules`, `settings`,
`stores`, `tags`, `terraform` and `version`, and `imports` is TypeScript class imports (`className` plus `importPath`),
not Terraform ones.

Reframe first, because the old design is obsolete. The original `octo capture <path-to-tfstate>` was written when octo
emitted HCL and never ran Terraform: capture was the only way results came back into the model. That is no longer the
gap: `validate` compares the plan against intent and `commit` reads responses back through Terraform outputs, so the
round trip for resources octo created is closed. What remains unsolved is the other direction, adoption: pointing octo
at resources that already exist and were never created by it.

Why this blocks real adoption: a team with an existing Terraform estate cannot start using octo incrementally. Their VPC
is in state as `aws_vpc.main`; octo's generated address is `aws_vpc.<resourceId>`, because the name passed to
`addTerraformResource(type, name, ...)` is chosen inside `toHCL()` and is conventionally `this.resourceId`, with no
per-instance override. Applying octo's HCL against that estate creates a second VPC rather than adopting the first. The
only path today is `terraform state mv` by hand for every resource, which is not an adoption story.

Why it lands in octo.yaml: octo.yaml is the supported surface; if it cannot express something, that thing is not
supported and is not documented. Adoption is a per-deployment fact (this environment's VPC already exists at that
address), so it belongs in the definition file, not in module code and not in a flag. It needs a new top-level key.

Design questions, all open:

- **Address mapping.** Does octo.yaml map octo resource id to existing Terraform address, or does octo emit `import`
  blocks and let Terraform do the matching? The `import` block route keeps octo out of state manipulation entirely and
  is
  the reason to prefer it.
- **Granularity.** Per resource is precise and verbose; per module is terse and cannot express a partially-adopted
  module. A real estate will need both.
- **Validation strictness.** When adopting, how much of the live resource must match what the module declares:
  response-mapped attributes only, every declared property, or declared properties with extras tolerated. Strict is
  right
  for correctness and will make adoption fail constantly on estates that drifted; this decision determines whether the
  feature is usable.
- **Gap reporting.** The half-adopted estate is the normal state for months. Octo needs to name what it models that the
  estate lacks, and what the estate has that octo does not model, without blocking progress on either.

Relationship to #1: both rewrite committed state, one rewriting context strings, the other writing entries octo never
created; design the state-rewriting step once and use it for both. Relationship to #97: both add a top-level concern to
`octo.yaml`; design them together. Demand-driven: it is worth nothing until a team with an existing estate wants in, and
worth everything the day one does.

A first case, from a live deploy: both executions create their code's log group (`/aws/lambda/<executionId>`,
`/ecs/<executionId>`). Where one of that name exists outside octo, such as one Lambda made by itself before octo managed
the function, the first apply fails `ResourceAlreadyExistsException`. Capture would adopt it instead.

Exit criteria: a project with an existing Terraform-managed VPC can declare it in octo.yaml, run `generate`,
`validate`, `apply` and `commit`, and end with that exact resource under octo's management, with no resource created,
replaced or destroyed by the adoption itself.

## 97. To do: a project's own listeners, from octo.yaml

What exists: octo narrates its whole run as events, and the stream is public: forty-five event classes in nine families,
`@OnEvent` subscribes by class, and subscribing to a base class catches its subclasses. Two listeners ship,
`LoggingEventListener` and `JournalEventListener`, and `settings.listeners` names them by type.

What does not: `settings.listeners` accepts those two types and nothing else. Registering a listener class of your own
means `octo.initialize(stateProvider, [{ type: MyListener }])`, which is driving octo from TypeScript, and there is no
path from a definition file to that call. `techniques/events-and-listeners.mdx` says so plainly today rather than
teaching the call, and it leaves the three things the page suggests building (a pull request comment, an audit trail, a
gate) reachable only by parsing the terminal report out of the log.

It matters more than it looks: the events stream is the seam the platform's own features are meant to ride on, and a
seam
nobody outside the framework can attach to is a seam in name only. The schema translation (#98) is the same shape on a
different method, and the two should be answered together, and with #96.

Design questions, all open:

- **How a class is named.** `imports` already binds a class name to a package for modules, and a listener could reuse
  it,
  or the `${import <path>#<export>}` reference a module input takes since `60a6a328`. `hooks` takes a different shape,
  an
  `importPath` plus a `method` returning what to register, which suits a listener less well because there is nothing to
  return.
- **Whether the same key covers schema translations.** A translation is registered against the same object at the same
  moment. One mechanism that registers whatever a project brings, listeners and translations alike, is probably one key
  rather than two.
- **What a listener may do.** A listener that throws is a hook by accident. The distinction the docs draw, that a
  listener observes and a hook participates, has to survive contact with user code, so decide whether an exception from
  a
  listener is swallowed or fatal.
- **Ordering.** Two listeners on one event, and the built-ins among them: `LoggingEventListener` owns stdout, so a user
  listener that prints has to be told to use stderr or be sequenced after it.

No state rewrite and no migration. Exit criteria: a project declares its own listener class in `octo.yaml`, the class
receives the events it subscribed to on a real run, and `techniques/events-and-listeners.mdx` teaches the declaration
instead of naming the gap.

## 98. To do: a project's own schema translations, from octo.yaml

Matching on shape is what lets two modules from two libraries interoperate, and the cost is that changing an anchor's
shape breaks every consumer matching on it. A translation is the escape hatch: register the schema consumers ask for,
the
schema producers now publish, and a function from the second to the first, and a lookup for the old shape finds anchors
publishing the new one and translates them on the way out. Old consumers keep working while they migrate.

What exists: `Octo.registerSchemaTranslation(from, to, translator)` delegating to `SchemaTranslationService`. Working,
and reachable only from in-process TypeScript. What does not: any way to call it. There is no `octo.yaml` key,
`octo-build` never calls it, and a `hooks` export is invoked with no arguments, so nothing a project writes ever holds
the
`Octo` instance. Across `packages/` it is called exactly once, by `model.abstract.spec.ts`. `techniques/schema.mdx` and
`fundamentals/anchors.mdx` name the gap, with the slower migration in its place: publish both shapes from your model for
a release, and remove the old one once nothing matches it.

Why close it rather than delete it: the two-shapes migration works when one team owns both the producer and the
consumer,
which is the case the catalog will least often be in. The whole argument for anchors is that a module written elsewhere
satisfies your contract; the day an anchor shape has to change is the day those consumers are the ones that cannot be
edited. Publishing both shapes also needs the producer to be willing and able to publish a shape it no longer believes
in, which a third-party module will not do. It becomes load-bearing the moment #1 lands.

Design questions, all open:

- **Where a translation is declared.** It is a property of a deployment, not of a module: this project's old consumers
  need this bridge. That argues for octo.yaml and against a module-level API, and for sharing one key with #97.
- **Where the translator function lives.** Unlike a listener, a translation carries code, so the declaration needs an
  `importPath` and an export name the way `hooks` does, rather than a bare class name. A module input already names one
  as `${import <path>#<export>}` (`60a6a328`).
- **Scope.** The service registers one translation per source schema, globally for the run. Whether that is right, or
  whether it should be per module instance, has never been exercised because nothing outside a unit test has used it.
- **Whether it survives a release.** A translation is by definition temporary. No mechanism says when one can be
  removed,
  and an unremoved one keeps two shapes agreeing by hand forever. A warning when a translation matched nothing during a
  run would answer it cheaply.

Same class of change as #96 and #97: a top-level addition to octo.yaml, no state rewrite. Exit criteria: a project
declares a translation in `octo.yaml`, a module asking for the old anchor schema receives an anchor publishing the new
one, and `techniques/schema.mdx` teaches the declaration instead of naming the gap.

## 99. To do: switch state providers safely

Rahul 2026-10-11: a user must be able to move between state providers (local, remote, and back) safely. There is no path
for it today.

## 100. To do: read an app's state to answer questions

A user cannot ask octo what an app holds: a function URL is printed once in a commit's output, or read with the AWS
CLI. Application code cannot read it either, such as `octo.getRegions()` at runtime. Wanted: a reader that opens the
latest committed state read-only, runs no octo command and changes nothing, and answers questions about it, from code
and from the command line. It lives in `octo` or in a package of its own; to decide. Found in the first commons deploy,
2026-10-30.

Rahul 2026-11-19: octo offers a library to probe a state at any level. It is pointed at any octo state file, reads it,
and answers a query with octo's own objects (every region of the production account) or a final value (the ALB's ARN).
It reuses the matching octo already has (`getModelsMatchingSchema`, `getOverlaysMatchingSchema`,
`getResourcesMatchingSchema`, `getAnchorsMatchingSchema`). Whether it is part of `octo` or a library of its own is
undecided.

## 101. To do: a server's `lambda` grant that reaches a function of its own app

`extends` and `stores` are built and live: the backend reads commons as a store, and the web app `extends` the backend,
three apps deep. The `aws-lambda-api` template's greeter reaches its private function by `iamStatements` and a literal
ARN. The `lambda` grant gives `lambda:GetFunctionUrlConfig`, but the template cannot use it: modules run a class at a
time, every `AwsServerModule` before any `AwsLambdaExecutionModule`, since an execution needs a deployment and a
deployment a server. A server granted an execution of its own app is that class-level cycle, so the grant works only
for a function of another app. To decide: per-instance module order, or the grant moving off the server. Whether another
account's function admits `lambda:GetFunctionUrlConfig` through `LambdaFunctionPermission`, which admits only the two
invoke actions, is not checked. `extends` through `RemoteStateProvider` was proven end to end on 2026-11-26, against a
local backend on LocalStack.

## 102. To do: a distribution that serves a bucket another app holds

A CloudFront S3 origin admits its distribution by adding a statement to the bucket's one bucket policy, a property of
`S3Storage`. A distribution in an app that `extends` another cannot change the parent's bucket, so it cannot serve one;
the web app serves only buckets of its own today. AWS keeps one bucket policy per bucket, so a statement of its own per
distribution, as the Lambda origin's `LambdaFunctionCloudFrontPermission`, is not open here: the bucket would have to
read every app's grants, or the grant move to something other than the policy. Found 2026-11-10.
`AwsCloudFrontServiceModule` states it as a `@limit` (2026-11-26).

## 103. To do: typed module inputs in rules

The rules POC was accepted 2026-11-22 (`packages/octo/src/services/rule/`; the rules file is read by `octo-build`'s
`YamlDefinitionService.resolveRules` and checked against `rules-v1.schema.json`). Module `inputs` is CEL's `dyn`, so a
misspelled field passes the type check: `has(self.inputs.<misspelled>)` is `false`, and a rule written as
`!has(...) || ...` holds for every module. `using-octo/writing-rules` warns of it. Typed per module class, from its
schema, the typo is refused before anything runs. The rule vocabulary needs its own design (#103 to #105).

## 104. To do: anchors as a kind a rule can select

A rule selects models, overlays and resources, never anchors, and a server's grants, a deployment's image and ports live
only on anchors, so "no production server is granted a staging table" cannot be written.

## 105. To do: a rule that follows an overlay to the models it joins

An overlay has no link to the models it joins, so a rule on a grant overlay cannot reach the server and the table it
connects.

## 106. To do: upload a local state to the web app

A user can upload an app's local state to the web app. There is no path for it today, and
`octo-frontend-web`'s coding standards say the app never uploads a state file; this feature changes that rule.

## 107. To do: list octo-mcp in the assistants' directories

`@quadnix/octo-mcp` is on npm and the MCP Registry (`io.github.quadnix/octo`), which the release publishes. It is in
no assistant's own directory of MCP servers (Claude's, Cursor's, GitHub's for VS Code), where a user finds and adds a
server without typing its command. Wanted: a listing in each, after checking which of them read the MCP Registry and
which take a submission of their own.
