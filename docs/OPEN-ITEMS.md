# Open items

Bugs and known defects only: something octo does wrong, or a gap that misleads or breaks something today. One entry per
problem; delete it when the problem is gone. What we mean to build is in `FEATURE-REQUESTS.md`.

The published docs describe the packages on npm. `main` running ahead of both is normal, and not an item here.

---

## 1. To decide: renaming the app rebuilds the whole stack

The app's name is in every resource's scope, so renaming it changes every id. In the ECS server template it plans
destroying and recreating the VPC, subnets, NAT gateway, ALB and service; only resources with `uniqueProperties` move.
Decide whether the app name belongs in the scope.

The cause is not only the app. A node has no id of its own: its context is its key plus its parent's context, a
resource's scope is those contexts, and its `resourceId` hashes the scope. So renaming any parent changes the id of
everything beneath it, and terraform reads a new id as a new resource. Some keys name something physical (`accountId`,
where a new id is right) and some are only labels (the app's name, a region's `regionId`, which is the module's `name`
input and separate from its `awsRegionId`). The hash cannot tell them apart. The other levels are not checked yet.
Removing only the app from the scope leaves every lower level as it is.

Terraform has no such limit: a `moved` block needs only the two addresses, and a person declares that they are the same
resource, VPC included. Octo can render one too; what it lacks is evidence of when to. `moveResources` looks only for a
shared `uniqueProperties` name, which about 14 of the 27 resource folders declare and a VPC, subnet or NAT gateway
cannot (18 of the 30 resources survive a rename; the other 12, among them EFS, which loses its files, are replaced;
a subnet's `subnetName` triggers it too). A `moved` block is never stored: each `generate` derives it from the committed
state against the new graph, so
it stops rendering once the commit records the new id.

An idea, not tested: treat a deleted and an added resource with the same class, module and `localResourceId` as one
resource, since a parent rename changes only the hash. A real move, such as a region now pointing at another AWS region,
matches the same way and must not be paired, so this needs the physical and label keys told apart first.

Moving to another account or region is the same split. `awsAccountId` and
`awsRegionId` are resource properties, not identity, and they select the provider a resource is created through, so a
move reached as an in-place update is something no cloud API can do. An account's context is its `accountId`, so a move
to another account changes every id beneath it and reads as an add and a delete, as it should. A region's context is
its `name`, a label (`aws-single-az-region.model.ts`); `awsRegionId` comes from the `regionId` input and is not in it,
so editing `regionId` from `aws-us-east-1a` to `aws-eu-west-1a` under the same name changes no id, and each resource
reads it as an update (`DynamoDB.diffProperties` turns it into a replace in the new provider, leaving the old table
behind). Exit criteria for that case: editing a region's `regionId` produces a diff naming the resource leaving the old
region and the one arriving in the new, and an apply leaves nothing behind in the old one.

A test case for it: on 2026-11-26 every overlay id became its kind and a hash of its keys (ten changed), so commons',
the backend's and the web
app's next `validate` shows what octo does when a parent's id changes under live resources.

## 2. To explore: write the journal from outside the process

A killed `octo` process (SIGKILL, closed terminal, cancelled CI job) loses its journal entries since the last state
save, and the running Terraform process's output. Rahul 2026-10-10: record from a separate process, so a dying command
cannot take its journal with it. That is a redesign of how events leave the process.

A cheaper first step to weigh against it (2026-11-25): `JournalEventListener` buffers entries and writes the file only
at a state save, the command's end and the unlock, while the Terraform log is already streamed record by record, kept
valid JSON. Streaming journal entries to the local file the same way, and uploading only at saves, would lose at most
the last entry locally; it does not cover remote state for a run killed before its next save.

## 3. To decide: a secret is stored in plain text

A secret reaches plain text by three routes, and all three wait on one design: how octo knows a value is secret, and
what it does with it (managed secrets, `FEATURE-REQUESTS.md` item 81, leans on it).

1. **A module input is journaled.** A secret passed as a module input is journaled in plain text, uploaded with remote
   state and kept in `.octo/` locally; nothing redacts it. Live today: `AwsCredentialsAccountModule` takes
   `secretAccessKey` as an input.
2. **A function's environment is rendered.** A value in `AwsLambdaExecutionModule`'s `environmentVariables` is written
   as-is into the generated `.octo-tf`, which is committed, and into Terraform state. Neither backend reads a secret
   yet; quadnix-commons' billing will, for its payment provider. It needs a secret store and a grant first.
3. **A response is written to state,** below.

### A response marked sensitive

Latent. The marking machinery exists and has no callers, so nothing
generated today is marked sensitive — which is why none of this has bitten yet, and why it is cheap
to fix before it does.

**What exists.** `OctoTerraformResourceScope.output(outputs, { sensitiveKeys })` records a per-key flag, and
`TerraformOutput.render` writes `sensitive = true` onto the output block (`terraform.type.ts:536`).
`TerraformModuleScope.variable(name, type, { default, sensitive })` does the same for an author-declared variable. That
flag is not a nicety: terraform refuses to plan a root output carrying a sensitive value without it, so the feature was
built to satisfy terraform, and the redaction is a side effect of that.

**No caller.** Grepping `packages/` and `apps/`, no resource in `octo-aws-cdk` passes `sensitiveKeys`. Every generated
output is unmarked. The first resource that needs it will find the two problems below rather than a working feature. A
mark already survives a folder boundary: the variable carrying a sensitive output to another folder is declared
sensitive.

**1. An external resource can never mark anything.** Its whole-result output is constructed with `sensitive: false`
(`terraform.service.ts:340`) and takes no option. This one is structural rather than an oversight — an external
resource's response shape is unknown at generation time, since the action has not run, so there are no keys to mark. The
decision to make is whether an external resource can declare its whole response sensitive, which is the only granularity
available to it.

**2. `response` is written to state in plaintext.** `terraform output -json` returns sensitive values in full; commit
maps them onto each resource's `response`; `synth()` includes `response`; and `saveModelState`/`saveResourceState` write
it into `resources-actual.json` and `resources-old.json`. No provider encrypts state, so the protection is where state
is kept — `RemoteStateProvider` keeps it out of the repository, `LocalStateProvider` does not — and depends on a choice
made in octo.yaml rather than on the value being marked. Worth deciding whether a marked response key should force the
choice, or at least warn.

**Already safe, and should stay that way:** terragrunt's `mock_outputs` are seeded from the producer schema's *declared*
response defaults and never from the live response, precisely so a regenerate after a commit cannot inline a real
applied value.

**Scope:** decide the external-resource granularity; decide what a marked key implies for the state provider. Then mark
the first real key in `octo-aws-cdk`, since an unused mechanism is an untested one, and check against real terraform
that neither folder's plan prints it.

**Exit criteria:** a resource declares a response key sensitive; the value is marked in the producer folder's output, in
the consumer folder's variable, and absent from any plan output on either side; and a test asserts it, so the wiring
cannot silently regress to unmarked.

## 4. To decide: CloudFront's ALB origin can be skipped, and is reached over plain HTTP

CloudFront's ALB origin was wired 2026-10-01 and never applied live: CloudFront reads the ALB's DNS name and routes to
it, and nothing else is done. Two gaps, both needing a design before anything is built:

1. **Anyone can skip CloudFront.** The ALB's security group admits its listener ports from `0.0.0.0/0`
   (`add-aws-ecs-alb-service.model.action.ts`), so its DNS name answers the whole internet directly. Fixes, none chosen:
   - a secret header CloudFront adds and an ALB listener rule requires (both halves exist: `customHeaders` on the
     origin, `AlbListenerRuleHttpHeaderConditionSchema` on the listener);
   - a security group rule from AWS's managed CloudFront prefix list, which security group rules cannot express today
     (they take only `CidrBlock`), and which the CloudFront module would add to the ALB family's group through an
     overlay of its own;
   - origin mTLS, which ALBs accept since 2026-01, once the ALB has an HTTPS listener (gap 2) and a client certificate
     exists (`FEATURE-REQUESTS.md` item 34).
2. **CloudFront reaches the ALB over plain HTTP.** The ALB has only an HTTP listener, so the origin is `http-only` and
   the hop crosses the internet unencrypted. Closing it needs an HTTPS listener and a certificate on the ALB
   (`FEATURE-REQUESTS.md` item 6,
   `aws-acm-https`).

## 5. To fix: the first commit after a refresh reports updates Terraform did not make

Reproduced 2026-11-26 on LocalStack with the `aws-s3-website` template: after changing only `website/index.html`, the
apply changed one object, but the commit listed three in-place updates (the bucket and both objects).
`CommitMode.commit`
(`commit.mode.ts`, around L322) counts an address as updated when its state digest differs from the one the last commit
recorded; the digest hashes each instance's attributes in the saved `.tfstate` (`getAddressDigests`,
`terraform-state.service.ts`). The first commit recorded digests from the state as the first apply left it; the second
apply's refresh then filled attributes the provider reads back (the bucket's `policy` and `website_*`, an object's
`metadata` and `tags` from null to `{}`), so untouched resources' digests moved once. Each resource shows it once, on
the commit after its first refresh.

Ignoring refreshed attributes needs per-provider knowledge, which the standards rule out. A fix to weigh: record the
digests from a refreshed state at commit (the commit already plans first), or take the updated addresses from the
apply's own plan in the journal.

## 6. To decide: delete the `octo build` job runner, or write it anew

`packages/octo-build/src/commands/build/`, the job runner that reads `build.yml`, is unreachable since 2026-11-26: the
CLI does not register it and no export or command name names it. Rahul 2026-11-25: most likely not needed; if it is, it
is written from scratch. The folder stays until that is decided.

## 7. To decide: a nested schema's default is declared but never applied

`getSchemaInstance` (`packages/octo/src/functions/schema/schema.ts`) applies only a module schema's own
`Schema<T>(default)`.
Nested schema classes declare defaults too (`AwsCloudFrontServiceModuleOriginSchema.connectionAttempts =
Schema<number>(3)`, eight more on the CloudFront route schema), and each action repeats them by hand
(`origin.connectionAttempts ?? 3`), so the declared default, which TypeDoc and the agent show, and the applied one can
drift apart. Octo cannot apply them: at run time it does not know a field holds a nested schema class; the only link is
`@Validate`'s `isSchema`, which validates and never fills. A fix needs a field to name its nested schema class at run
time (a marker such as `@SchemaOf(RouteSchema)`, or `isSchema` that also applies defaults). Re-checked 2026-11-25.

## 8. To fix: the rules logger counts everything as nodes

`LoggingEventListener.onRulesEvaluated` logs `holds for 5 node(s)` for a rule selecting modules
(`logging.event.listener.ts:211`). The rules POC was accepted 2026-11-22 (`packages/octo/src/services/rule/`).

## 9. To check: the shop's second apply, which LocalStack cannot run

The shop on the docs site was captured on LocalStack (2026-11-26). LocalStack Community has no ECR, so checkout's
second apply and commit (publishing its image, then creating the function) were never run: `getting-started/shop-stack`
shows those steps as commands without output, and `using-octo/destroying-infrastructure` removes the receipts bucket
from the first-pass shop. Capture both against a real account when one is used for the docs.

## 10. To fix: an agent does not look up a project's own modules

The knowledge eval's `project-module-billing-app` request (2026-11-26, Haiku), answered by the project's own
`AcmeBillingAppModule`, was not met: the agent searched only the docs' Modules and never the project's, which the
project map lists as "Modules, 2 entries" with no line saying to look it up with `projectDirectory`, unlike the rules
line beside it. Make the project map's code collections say how they are looked up, then ask the request again.

## 11. To fix: a child app that imports only its parent's region fails with no hint

Found 2026-11-26 proving `extends` on remote state: a child that `extends` a parent and imports only the
parent's region module class (as `using-octo/building-on-other-apps` says is enough) fails `generate` with "No
matching input found to process action!" for `child-bucket-module.metadata.awsAccountId`: the module's
`registerMetadata` reads the account above the region, whose class is not imported, and `transaction.service.ts`
(around L409) throws without naming the missing import. Importing the account module's class fixes it. Either the docs
say to import every ancestor's module class, or octo reads them without it, or the error names the class to import.
