# Resource identity: implementation plan

Octo owns the identity of every resource and overlay, and a rename is proven to be a rename. This plan is the
design agreed on 2026-11-29 and the order to build it in. It replaces open item 1 in `docs/OPEN-ITEMS.md`
("renaming the app rebuilds the whole stack"); delete that item when stage 5 lands.

Read `AGENTS.md` and `docs/CODING-STANDARDS.md` first. Never commit anything under `docs/` without the owner's
permission, this file included.

---

## 0. Status (2026-12-06): read this first

Everything in this plan is built on branch `resource-identity`. Sections 1 to 4 are the original plan; where they
name `locatedBy`, a resource's distinguisher or `uniqueProperties`, section 5's "Revision" replaces them. The code
wins wherever this file disagrees.

**The design as built.** Octo builds every id as `<kind>-<8 hex>` (`packages/octo/src/utilities/identity/`). A
rename is settled from the root down (`IdentityUtility.pair`): one gone and one appeared of a kind under the same
parents is a move; several is `RenameTransactionError`. `@Resource` takes exactly three options:

- `provider: { accountId, regionId? }`: the properties naming where the resource lives. A change is a delete and an
  add, never a move.
- `uniqueBy: (path | { parent: '<kind>' })[]`: what the provider's documentation says is unique for the kind, as an
  AND with the provider's values. A change is a move; generate refuses two resources of a class with equal values.
- `destroyLosesData`.

The three rules for `uniqueBy` (in the `@Resource` docblock and `docs/CODING-STANDARDS.md` "Naming a resource"):

1. List only what the provider's documentation says is unique for the kind.
2. A value the user could have typed exactly is a property path; a value built by octo or another resource (a name
   holding a model's name, an ARN) is `{ parent: '<kind>' }`. Otherwise a rename above it is refused.
3. Never list the account or region: `provider` supplies them.

`@Overlay` keeps `distinguishedBy` (constructor anchors' models, plus the listed values).

**The commits, in review order** (the branch history was rewritten on 2026-12-06 so it holds only the final design;
the owner restarts the review from the first):

| Commit | Package | What |
|---|---|---|
| `10343f41` | octo | A subnet's key is its name; the unused region argument is gone |
| `814be3fd` | octo | The core: identity, pairing, `provider` and `uniqueBy`, the rename refusal, scenario spec, README |
| `38e4183b` | octo-event-listeners | The journal records a rename refusal |
| `b91760cb` | octo-aws-cdk | Every resource and overlay takes octo's ids, `provider` and `uniqueBy` |
| `266923d4` | octo-aws-cdk | `dynamodb-global` replica blocks are named `<resourceId>_<account>_<region>` |
| `ba5bf0a3` | octo-aws-cdk | Live e2e: apply, rename the app, apply, rename a region, apply; no create or delete |
| `247728de` | octo-docs | The site pages on ids and renames |
| (next) | docs | This file, `ARCHITECTURE.md` and `CODING-STANDARDS.md` |

The first three were committed with `--no-verify`: `octo-aws-cdk` compiles only from `b91760cb`. At `b91760cb`
octo (1039), octo-event-listeners (96) and octo-aws-cdk (496) build and pass; at the tip the full pre-commit hook
passes. A local branch `resource-identity-backup` held the pre-rewrite history (same final tree); it is not pushed.

**Open, in order:**

1. The owner's review of the seven commits.
2. Run the live rename e2e: `packages/octo-aws-cdk/test/modules/renamed-modules.e2e-spec.ts`, with `-u`, never `-t`. It
   needs a fresh AWS SSO sign-in with time for three applies and a destroy.
3. `packages/octo-mcp/test/knowledge-eval/project/state/*.json` is state in the old format; re-record it with a
   knowledge-eval run (paid; only with the owner's go-ahead).
4. `apps/octo-docs` still shows example ids from before (such as `ee46b46d`); the docusaurus build fails on
   `/sdk/octo-aws-cdk` links, not yet checked against `main`.
5. The owner's call: rename `@Overlay`'s `distinguishedBy` to `uniqueBy` for one vocabulary.
6. Later: EKS needs `provider` to name a cluster as well; the provider registry is keyed by account and region.
7. Not built: the harness check running generate twice (section 5, "Not done").
8. On merge, with permission: delete open item 1 from `docs/OPEN-ITEMS.md`, and this file.

---

## 1. The problem

Terraform tracks a resource by its address. Octo uses a resource's `resourceId` as that address. When the address
changes, Terraform deletes the old resource and creates a new one, unless a `moved` block says the two addresses are
the same resource.

Today `resourceId` is `<localResourceId>-<hash of scope>` (`packages/octo/src/resources/resource.abstract.ts:88`):

- `localResourceId` is a string each module author writes in an action, with no rules and nothing checking it, for
  example `` `subnet-${subnet.subnetId}` ``.
- The scope is the contexts of the models the creating node sits under
  (`getResourceScope`, `packages/octo/src/services/transaction/transaction.service.ts:900`). A context is built from
  model keys, such as `region=prod,account=123,app=octo`.

So every id is built from labels the user can change: the app's name, a region's name, a subnet's name. Rename any of
them and every id beneath it changes, and Terraform rebuilds a VPC, a subnet, a NAT gateway or an EFS (which loses its
files) that did not change at all.

Octo has one recovery mechanism, `uniqueProperties` (`packages/octo/src/decorators/resource.decorator.ts:75`): a
deleted and an added resource of one class holding the same cloud-unique name, such as a bucket name, are paired and
moved (`moveResources`, `transaction.service.ts:1019`). It works only where the resource has such a name; about 12 of
30 resources do not.

Overlay ids have the same flaw: each module builds them from values it picks, such as
`` `aws-lambda-execution-overlay-${hash([region.regionId, execution.executionId])}` `` (14 sites in
`packages/octo-aws-cdk/src/modules/**/*.module.ts`).

**Goal:** a resource's id changes only when the resource itself changes, its own label or its place. When it changes,
octo decides with proof, never by guessing, whether it is a move (the same infrastructure under a new address) or a new
resource.

---

## 2. The design

### 2.1 Octo builds every id

A resource id is built by octo from three parts. No author writes an id.

```
resourceId = <resource kind> + hash(<scope>) + <distinguisher>
```

- **Kind:** the resource's `NODE_NAME` from `@Resource(...)`.
- **Scope:** the context of the node whose action created the resource, model or overlay, **including that node
  itself**. Today the scope holds only the models the node sits under, so two subnets in one region give their
  resources the same scope and only the author's string keeps them apart. That changes.
- **Distinguisher:** only for a resource of which one creating node makes several copies (section 2.4). Otherwise
  empty.

An overlay id is built the same way, by octo: the overlay's kind, the contexts of the nodes it joins (the models its
anchors belong to), and a distinguisher when one set of joined nodes carries several overlays of that kind. An
overlay's resources take the overlay's context as their scope.

### 2.2 Model keys are the user's name, as given

A model's key must be unique within its kind, and octo already refuses two models of one kind with one key. The key
is the user's input, as given. No base model builds a key from a parent's key: a model's context already appends its
parent's.

Two base models build keys from parents today:

- `Subnet`: `this.subnetId = region.regionId + '-' + name` (`packages/octo/src/models/subnet/subnet.model.ts:81`).
  This must change, because a region holds many subnets and renaming the region would rename all of them at once,
  which octo has to refuse (2.3).
- `Execution`: `{serverKey}-{deploymentTag}-{regionId}-{environmentName}-{subnetName}`
  (`packages/octo/src/models/execution/execution.model.ts:38`). It is harmless, since one execution exists per set of
  parents and it has no siblings, but its key is redundant: its parents already say everything. Decide in stage 2
  whether to drop it.

A module author extending a base model (for example `class AwsSubnet extends Subnet`) passes the user's name through,
never one built from a parent's. Octo cannot enforce this; the docs state it.

### 2.3 The rename rule

Octo has the committed resources (old) and this run's resources (new). Each resource's scope is a chain of parts, each
part a node context such as `region=prod` with its parent chain. Octo pairs old and new like this:

1. **Equal ids:** the same resource. Nothing to pair.
2. **Collect parts:** the parts present in old scopes and in no new scope are *gone*. The parts present in new scopes
   and in no old scope are *appeared*. Compare parts by kind and parent, never by position in the chain: a subnet's
   chain and a VPC's chain have different lengths.
3. **Settle top-down:** starting from the root, for each parent already settled, group the gone and appeared parts of
   one kind under that parent:
   - exactly one gone and one appeared: a rename, so pair them;
   - only gone, or only appeared: deletions, or additions;
   - more than one candidate either way (two renamed, or one renamed plus one added): **refuse**, naming the parts. The
     user renames one per commit.
4. **Rebuild each old id:** for each old resource whose id is not in new, substitute every settled pair into its scope
   (and into any node its distinguisher names), and rebuild the id. If that id exists in new and no other old resource
   took it, it is a move. Otherwise the old resource is deleted.
5. **Distinguishers:** under one scope and one kind, one gone distinguisher and one appeared is a rename, so a move.
   More than one candidate: refuse.
6. **Provider:** a move is valid only if the provider behind the resource points at the same AWS account and region.
   Compare what the provider points at (account id and region, as registered with `TerraformService`), never the
   alias text: an alias can be named after a label (`accountName`,
   `packages/octo/src/services/terraform/terraform.service.ts:572`).
   This also applies to equal ids (step 1): two regions swapping names keep their ids but each address now reaches
   another region. A resource whose provider target changed is deleted through the old provider and created through the
   new one. Preferred mechanism, to verify in stage 1: put the provider target into the id's hash, so a changed target
   is a changed id and no separate check is needed.

A move is written as a `moved` block (`TerraformService.moveResource`, `terraform.service.ts:779`); `commit` already
reads moves as updates (`packages/octo/src/modes/commit.mode.ts`, the `getMoves()` block). An external resource uses
the same pairing in place of today's unique-name successors (`getExternalResourceSuccessors`,
`transaction.service.ts:379`).

Within one commit, deleting one resource and adding another in the same place is a move: the user asked for the same
end state. A user who wants a fresh resource deletes it in one commit and adds it in the next. Octo never causes
downtime on purpose.

### 2.4 The distinguisher

A resource or overlay of which one creating node makes several copies declares what tells the copies apart, once, on
its class. Module authors never think about it. Each entry is one of:

- **one of its properties holding a plain value**, such as an ALB listener's `port` or an image tag;
- **a node it has a copy per**, such as the execution behind an ALB target group, or the subnet of an EFS mount. Octo
  stores that node's context, never its name as a string, so a rename of that node is settled top-down like the scope.

A class that declares nothing is one per creating node, and octo refuses a second one in the same scope when it is
created.

Why a node, never its name: `executionId` holds its parents' names, so a target group distinguished by `executionId`
would change with every region rename, and an ALB in front of two executions would have two gone and two appeared
target groups under one scope, which step 3 refuses. Distinguished by the execution node, the execution is settled
first and the target group follows.

Worked example, to check the design against:

```
ALB "api" in region "prod", target groups for executions E1 and E2.
target group ids: alb-target-group + hash(scope of ALB "api") + context(E1)
                  alb-target-group + hash(scope of ALB "api") + context(E2)
User renames region prod → production.
  settle: region prod → production; then everything under it, E1 and E2 included.
  rebuild: each old target group id with the pairs substituted gives exactly one new id. Two moves, no refusal.
```

The owner agreed to this part in principle and wants it revisited with this example before stage 3 is built.

Existing distinguishers in `octo-aws-cdk`, from the current `localResourceId` patterns:

| Copies of | Distinguisher today | Becomes |
|---|---|---|
| `alb-listener` | `albName` + `listener.Port` | property `port` |
| `alb-target-group` | `albName` + `executionId` | node: the execution |
| `efs-mount` | `subnetId` + `filesystemName` | nodes: the subnet and the filesystem |
| `sec-grp-efs-mount` | `subnetId` + `filesystemName` | nodes: the subnet and the filesystem |
| `lambda-function-permission` | `executionId` + `grant.functionName` | node: the granted function's execution |
| `lambda-function-cloudfront-permission` | `distributionName` + `originId` | property `originId` |
| `cloudfront-invalidation` | `distributionName` + `bucketName` | node: the bucket's service |
| server S3/DynamoDB/Lambda access overlays | `serverKey` + bucket/table/function + prefix | the joined nodes, + property `accessPrefix` |
| `aws-ecr-image-tag-overlay` | `accountId` + `imageId` + `imageTag` | property `imageTag` |

Verify each row against the code in stage 0; the table is the starting point, not the answer.

### 2.5 What stays and what goes

- **Goes:** `localResourceId` as an author argument; every overlay id built in a module; `uniqueProperties` as the way
  moves are found (`moveResources`'s second half, and the unique-name half of `getExternalResourceSuccessors`).
- **Stays:** `uniqueProperties` as the refusal of two resources claiming one cloud-unique name in one graph
  (`transaction.service.ts:793`); it is a check on names, not identity. Rename it in stage 5 if the name no longer
  fits.
- **Stays:** moving a resource whose folder changed (`moveResources`'s first half). A renamed module is still a moved
  folder.
- **Changes:** code that finds a resource by building its id or context as a string. Each must reach the resource
  through the node that owns it.

### 2.6 Rejected, so nobody reopens them

- **Pairing by look-alike, by properties or by position among siblings:** each guesses; position also breaks on every
  insert, delete or reorder.
- **Ids stored in state on first sight, and linked on every run:** sound, but it changes everything the core is built
  on.
- **The user stating the pairing (a flag or a field):** it requires the user to know octo's internals.
- **A migration from today's ids:** none. Deployed stacks are deleted and recreated by the owner.

### 2.7 Accepted limits

- Several siblings of one kind renamed in one commit, including through one `${env.KEY}` shared by their names
  (`${env.KEY}` substitutes anywhere in a string,
  `packages/octo-build/src/utilities/definition/yaml/yaml-definition.service.ts:189`): refused, one rename per commit.
  The user controls those names.
- A label renamed and the old label reused for a new node in one commit, or two labels swapped: the config cannot
  express the user's intent. Octo follows the labels, and `validate` must show it plainly.
- A distinguisher holding a value that changes every run: the author's mistake. The harness check in stage 1 catches
  it in their first test.
- The id's hash grows from 6 to 8 hex characters. No further guard against collisions.

---

## 3. Stages

The most expensive and least proven parts come first, so problems surface early. Each stage ends green: format, lint,
build and unit tests, as `README.md` B prescribes.

### Stage 0: inventory (small, done before any code)

Produce, as a short note in this file's stage 0 section or in the first PR description:

- every resource construction in `packages/octo-aws-cdk/src/**/*.action.ts` (28 actions, 30 resource classes) with its
  current `localResourceId` pattern and its distinguisher under 2.4;
- every overlay id site (14) with its joined nodes and distinguisher;
- every place that builds a resource or overlay id or context as a string to find it;
- whether every resource knows its provider target (account id and region) at construction, which decides the
  mechanism in 2.3 step 6.

Stop and report if a resource does not fit 2.4.

### Stage 1: the core identity and the rename rule, proven in `octo` alone (largest risk)

In `packages/octo` only, with octo's own test models and resources (`packages/octo/src/utilities/test-helpers/`):

1. Octo builds the resource id: kind + hash of the scope including the creating node + distinguisher. The scope
   includes the creating node (`getResourceScope`). The hash is 8 hex characters.
2. The distinguisher declaration on `@Resource` and `@Overlay` (2.4), and the refusal of a second undistinguished copy
   in one scope.
3. Octo builds the overlay id (2.1).
4. The rename rule (2.3), replacing the unique-name pairing in `moveResources` and `getExternalResourceSuccessors`.
5. The provider rule (2.3 step 6).
6. A `TestModuleContainer` check that runs `generate` twice on the same input and requires identical ids.

Prove it with a scenario spec in the style of `transaction-scenarios.spec.ts`, one case each, expected outcome first:

| Scenario | Expected |
|---|---|
| app renamed | every resource moves |
| region renamed | everything under it moves |
| app and region renamed together | everything moves |
| one subnet renamed | its resources move |
| region renamed and one subnet deleted | the rest move; the deleted subnet's resources are deleted |
| subnet moved to another existing region | delete and add, no move |
| two subnets of one region renamed | refused, naming both |
| region renamed and a region added | refused |
| one region's account or AWS region changed | delete and add through the two providers |
| two regions in different AWS regions swap names | delete and add |
| an alias-named provider's label renamed, same account and region | moves |
| one listener port changed, another unchanged | the changed one moves |
| target groups per execution, region renamed | all move (the 2.4 example) |
| a resource deleted and another of its kind added in its place | move |

`octo-aws-cdk` stops compiling after this stage; that is expected (staged refactor: core first, dependents after).

### Stage 2: base models

- `Subnet`'s key becomes the user's name (2.2). Update every caller of `subnetId` in `packages/octo` and
  `packages/octo-aws-cdk`.
- Decide `Execution`'s key (2.2), with the owner.
- Docs for module authors: a model's name is the user's name as given (`apps/octo-docs`, per
  `docs/DOCUMENTATION-STANDARDS.md`).

### Stage 3: the hardest real families in `octo-aws-cdk`, proven live

Port the region, subnet and VPC family (`aws-*-region`, `aws-simple-subnet`), the ECS execution and ALB family, and
the CloudFront service family: they hold most distinguishers and overlays. Revisit 2.4 with the owner first, using its
worked example.

Prove with a live e2e, extending `packages/octo-aws-cdk/test/modules/renamed-modules.e2e-spec.ts` or the ECS server
template's suite (`packages/octo-templates/src/aws-ecs-server/main.e2e-spec.ts`): apply, rename the app, apply again,
and assert zero destroys and zero creates; then the same for a region rename. Run live suites with `-u`.

### Stage 4: every other module

Port the remaining modules and resources. Each module's specs and e2e suites pass. Replace every lookup that builds an
id or context string (stage 0's list).

### Stage 5: clean up and document

- Remove `localResourceId` as an argument, overlay id construction in modules, and the unique-name pairing. Keep and,
  if needed, rename the unique-name refusal (2.5).
- `docs/CODING-STANDARDS.md`: replace "Naming a resource" with the new rules (octo builds ids; declare a distinguisher;
  pass nodes, never their names). `docs/ARCHITECTURE.md`: identity and the rename rule.
- `apps/octo-docs`: what a rename does, what octo refuses and why, and the one-rename-per-commit rule.
- With the owner's permission: delete open item 1 from `docs/OPEN-ITEMS.md`, and this file.

---

## 4. Still open

All three are settled; section 0 holds what remains.

- The distinguisher (2.4): replaced on resources by `uniqueBy` (section 5, "Revision"); overlays keep
  `distinguishedBy`.
- `Execution`'s key (2.2): kept (section 5, "Decisions").
- The provider rule's mechanism (2.3 step 6): `provider` values are the identity's location (section 5, "Revision").

---

## 5. Implementation notes (2026-12-02, branch `resource-identity`)

What was built, and where it departs from the plan above. Review these before merging.

### Stage 0 findings

- **Provider target (2.3 step 6).** No resource knows its provider at construction: the provider is picked
  in `toHCL` from its properties (`awsAccountId`, `awsRegionId`). Decision: each resource class declares
  `locatedBy` (the properties holding where it lives), and those values are in the id's hash and in the
  pairing group, so a changed target is a changed id and never a move. CloudFront and IAM declare the
  account only; `dynamodb-global` declares none.
- **Distinguishers (2.4), verified against the code.** With the creating node now in the scope, most rows
  of the table need nothing: one overlay per mount, per origin, per invalidation. What remains:
  `alb-listener` by `Port`; `alb-target-group` by `Name` (the user's target group name, not built from a
  model name, so no execution node is needed); `cloudfront-function` by `name`; `lambda-function-permission`
  by `{ parent: 'lambda-function' }` (its function name is the execution id, which holds the region's name).
  A node distinguisher is a *parent resource* of a kind, not a model: it needs no new constructor argument.
- **Overlay ids.** An overlay's identity is the models of the anchors it is *constructed* with; anchors
  joined later with `addAnchor` are not part of it. The ALB overlay (targets), the ECS and Lambda execution
  overlays (cluster, grants, images, mounts) and the execution security group overlay (sidecars) are
  constructed with their own anchor and join the rest, so a target added does not rebuild the ALB's
  listeners. Joining all anchors, as 2.1 reads, would have. `aws-server-s3-access-overlay` is distinguished
  by `accessPrefix`, `aws-ecr-image-tag-overlay` by `imageTag`.
- **String lookups.** Nine actions found a resource by building its local id
  (`actionInputs.resources['alb-' + name]`); each now reaches it through the node that owns it.

### Decisions

- `Execution`'s key (2.2): kept. It holds its parents' names, but one execution exists per set of parents,
  so a region rename pairs it 1:1 (scenario "target groups per execution" proves it).
- Test resources keep fixed ids through `AResource.withIdentity(id)` before `new`, so ~450 spec sites did not
  change. Resources read from state restore their id and identity the same way.
- Pairing runs over the whole committed graph, not only the deleted resources; with only the deleted ones,
  unchanged parts read as new and paired wrongly (caught by the scenario spec).

### Not done

- **Stage 1 item 6, the harness check running generate twice.** Built and reverted: `runModules` cannot
  compose a second time because specs seed models once with `createTestModels`, and the harness resets them
  after each commit; 195 `octo-aws-cdk` specs failed on unresolved inputs. Needs a different design.
- **Stage 3 live proof.** `renamed-modules.e2e-spec.ts` has a new case (apply, rename the app, apply, rename
  a region, apply; assert no create and no delete). It was not run: the AWS sign-in had too little time left
  for two applies and a destroy, and a token expiring mid-run would leave infrastructure behind.
- **`packages/octo-mcp/test/knowledge-eval/project/state/*.json`** are tracked state in the old format
  (`localResourceId`, `scope`). They need re-recording by a knowledge-eval run.
- Deleting open item 1 from `docs/OPEN-ITEMS.md` and this file: waits for the owner.

### Revision (2026-12-05): `provider` and `uniqueBy`

Agreed with the owner in review; replaces `locatedBy`, `distinguishedBy` and `uniqueProperties` on `@Resource`
(folded into the commits listed in section 0).

- `provider: { accountId, regionId? }` names the properties picking the resource's provider. Its values are the
  identity's `location`, so a changed account or region is always a delete and an add. `addOctoTerraformResource`
  reads it from the class; `toHCL` no longer passes one. External resources declare it for their id only: Terraform
  rejects an `aws.*` provider on a `null_resource`, so nothing is written to their blocks. Verified on LocalStack
  (Terraform 1.15, AWS provider 6.74): a `moved` block across accounts orphans the old object; a provider region
  change under one address is silently ignored, because provider v6 records each resource's region in state.
- `uniqueBy` lists what the provider's docs say is unique for the kind, as an AND with the provider's values: a
  property path (with `[]` for arrays), or `{ parent: '<kind>' }` for a value built by octo or another resource.
  Its values are the identity's label and parents, so a change pairs like a rename (a move). Generate refuses two
  resources of a class with equal tuples.
- Accepted: names unique worldwide (bucket names, CloudFront aliases) are only checked within one account and
  region; AWS refuses the duplicate at apply. `cloudfront-distribution` lost its policy-name checks (independent
  names cannot be one AND); AWS refuses those at apply too.
- `@Overlay` keeps `distinguishedBy`. Renaming it to `uniqueBy` for one vocabulary is the owner's call.
- The id stays `<kind>-<8 hex>`: the provider is compared through `location`, which never pairs across values.
- `dynamodb-global` declares no provider; each replica block is `<resourceId>_<account>_<region>`.
- Not done: EKS will need `provider` to name a cluster as well (the Kubernetes provider targets a cluster), and the
  provider registry is keyed by account and region. The live rename e2e is still not run (SSO sign-in expired).
