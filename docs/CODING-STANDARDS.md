# Coding standards

Rules for writing code here. Each is an imperative to follow, with no rationale. Where the code and
this file disagree, the code wins: fix the file. A rule belongs here only if it changes what someone
writes and nothing (lint, prettier, the compiler, a test) already enforces it.

## Naming

- Full US English words: `address`, not `addr`. Single letters only in a lambda, a loop, or a test
  local.
- `A` prefixes an abstract class, `I` an interface, `Schema` a schema class. An abstract event family
  keeps its name: `ModeEvent`, not `AModeEvent`.
- `dictionary.dic` takes names we do not control (a package, an AWS id segment, a Terraform
  attribute) at first sighting, and our own words once they recur three times. Below that, use
  `// eslint-disable-next-line spellcheck/spell-checker`. Never shorten a word to pass spellcheck. A
  file that is not prose turns the rule off in its project's `eslint.config.js`.
- A **command** is one `octo` process. A **run** is one lock, from the `generate` before it to its
  release. A **cycle** is a dependency loop and nothing else. The **journal** is the files a command
  records.
- Do not rename something that works.

## Files

One concept per folder; the suffix carries the meaning. One class per file, except an area's errors,
an area's events, and a container-registered class with its factory.

| Suffix                                               | Holds                                                                        |
|------------------------------------------------------|------------------------------------------------------------------------------|
| `*.model.ts`, `*.overlay.ts`, `*.anchor.ts`          | one node class                                                               |
| `*.resource.ts`, `*.module.ts`                       | one resource / module class                                                  |
| `*.schema.ts`                                        | schema classes only, never in the file of the class that consumes them       |
| `<verb>-<node>.<model\|overlay\|resource>.action.ts` | one action, under `models/<node>/actions/` or `overlays/<node>/actions/`     |
| `*.service.ts`                                       | one stateful class, kept as long as its holder lives                         |
| `*.factory.ts`                                       | container factories for third-party classes, such as an SDK client           |
| `*.utility.ts`                                       | one class of `static` methods, holding no state                              |
| `*.helper.ts`                                        | one internal class only the code beside it, or its package's own tests, uses |
| `*.error.ts`                                         | the error classes of one area                                                |
| `*.tool.ts`                                          | one MCP tool                                                                 |
| `*.type.ts`                                          | shapes only: types, no class                                                 |
| `*.interface.ts`, `*.decorator.ts`, `*.abstract.ts`  | one interface / decorator / abstract class                                   |
| `*.spec.ts`, `*.e2e-spec.ts`, `*.ispec.ts`           | tests of the file beside it, and e2e and integration suites                  |
| `index.ts`                                           | re-exports; a CLI's or server's starts the program                           |

In `octo` a service is container-registered with its `*ServiceFactory`; elsewhere its owner constructs
it and it has no factory.

Prefer a class. A bare function only where a class cannot work: decorators and type helpers.

## Models, anchors and overlays

- An anchor carries what its consumers read: its model's properties, read off the model even when one
  never varies (`subnetName: subnet.subnetName`, never `'default'`), and the module's own data they
  need. A marker telling two anchor schemas apart (`serverless: true`) needs neither.
- Type an overlay's anchors to the anchors it takes: each position names its anchor or
  `MatchingAnchor<Schema>`, never `AAnchor<BaseAnchorSchema, any>`.
- Construct an overlay with the anchors of what it is, and join with `addAnchor` what it can gain or
  lose, such as an ALB's targets. Declare `distinguishedBy` only where several overlays of one class
  join the same models.
- A model's key is the user's name as given. Never build it from a parent's name: its context
  already holds the parent's.
- Two modules implementing the same model shape their inputs and overlays alike. Compare with the
  sibling before adding a field.
- To touch another module family's resources, join its model's anchor with an overlay of your own.
  Two families sharing resource logic each keep their copy.
- A module composes offline; only an action reaches the network.
- Do not ask the user for what octo knows. Derive an input that repeats a known fact, drop an input
  where one value is always safe, and check a limit one module imposes on another where they meet.
- A module input takes the model of anything octo manages, never its identifier. A literal ARN, name
  or account id is only for what octo does not build, such as an SES identity or a certificate.

## Resources

- A resource owns one thing and never derives another. Where one thing holds many (a repository
  holding images), the container is a model and each thing inside it an overlay with a module of its
  own. Prefer an overlay to a new base model.
- A policy or grant is part of the resource it guards, set through a method on that resource
  (`S3Storage.addPermission`), never a resource of its own. A resource carries only the grants it
  decides; no generic inline policy.
- A resource another app may attach to never manages that attachment as an exclusive list on itself.
  The attachment is a resource of its own.

### Naming a resource

- Octo builds every id; never write one. Declare `provider` with the properties naming the account
  and region a resource lives in, external resources included.
- Declare `uniqueBy` with what the provider's documentation says is unique for the kind, never the
  account or region. A value the user could have typed as it is (`Port`) is a property; one built by
  octo or another resource (a name holding a model's name, an ARN) is `{ parent: '<kind>' }`.
- Pass nodes, never their names: a resource reached by building its id or context breaks on rename.
- Octo never derives a provider's name for a thing; the user names it.
- What names the thing goes in the id; what does not is not a diff. Changing an identity input is an
  add and a delete. A write-once resource reports nothing for inputs that only describe how it was
  made.

### Parents

A resource is a parent only if the provider needs it first. Answer from the provider's API reference
or a live call, never from memory:

1. Does the call carry a value the provider assigns at creation (a `vpc-…` id, a function URL)? Read
   it with `terraform.getRef(parent, key)`; it is a parent.
2. Does the provider reject the call while the other is missing (a bucket policy naming a missing
   role)? It is a parent: `getRef` where a value is used, `explicitParents` where none is.

Two noes mean it is not a parent: build what you need from names somebody chose, through a method on
the resource that reads them (`IamRole.addS3BucketPolicy`). A parent is never a literal.

- A parent may also be taken only to wait, where the result would otherwise be wrong. A parent must
  never close a cycle; where it would, settle for something weaker and say so in the resource.
- A parent found after construction is added by a method on the child that records why
  (`EcsService.addAlbTargetGroup`). An action never calls `addChild` for a resource. `declare parents`
  lists every kind; the constructor's `parents` lists only those passed at construction.
- Reach another module's resource through the node that owns it, with `searchBoundaryMembers: false`.
  A boundary search only when it filters on a `uniqueBy` key.

### Behaviors

`addChild` already orders a child born or dying with its parent. Add a behavior only for a child that
survives while its parent comes or goes:

1. List the diffs each side really emits, from its `diff()` and `diffProperties()`.
2. Each child UPDATE and REPLACE waits for the parent's ADD and REPLACE.
3. The parent's DELETE waits for each child UPDATE and REPLACE.

Never name a pair that cannot occur, nor the reverse of an existing wait. Open each group of
behaviors with a `// Before <action> <resource> must <action> <parent>.` comment, and assert them
with `hasMatchingBehavior` in the resource's spec. `LambdaFunction` is the worked example.

### External resources

- Declare its parents and behaviors anyway; octo orders it, Terraform cannot. Where nobody can know
  whether something still points at it, defer the deletion rather than guess.
- An action does one verb. Where the cloud makes one look like two, the other half is another
  action's work.
- Record an action's response in octo state, never in a file.
- A record kept outside the committed graph is enumerable (`IStateProvider.listStates`) and reported
  by `validate`. Never clear one to hide it.

## Services, utilities and factories

- A class a package exports only for a sibling package to use, through a `package.json` subpath, is
  `@internal` whole. `@group` goes on what a package's public entry exports.
- An exported utility is public whole, every method documented, never part `@internal`. Export one
  only when a module author would find it hard to write. Generic helpers go into `octo`.
- A factory for a global service passes its own region (`us-east-1` for CloudFront, IAM).
- A resource registers the factories it needs, in its own `index.ts`.

## Functions

- A function carries one scope of work; medium is fine. Never split to shorten.
  `AwsSimpleSubnetModule.onInit` is the reference.
- Separate blocks with a blank line and a one-line `//` comment naming each.
- Extract on the third occurrence.
- Guard clauses first, then the work, then the return.

## Comments and JSDoc

- JSDoc is the public documentation of what it is attached to. After every edit, re-read the
  docblock of each item you touched and fix whatever is no longer true. It records the item's
  important details, never the edit: when a detail changes, the docblock changes with it.
- A docblock says what the item is, what it does, and when and how to use it. Never how it works inside.
- Say what the code is, never how it got there or why it was chosen. No "previously", "no longer",
  "used to".
- A docblock is one or two lines, longer only for a contract a caller cannot infer: a precedence
  rule, an ordering, all-or-nothing behavior. Never restate the line below.
- In `packages/`: `@group <Area>/<Name>` on every exported class, `@internal` on what users never
  call, `@example` on what a user constructs. Write what an item is for, not how octo achieves it.
- A CLI command's docblock is its reference on the docs site: what it does, when to run it, what it
  reads, and what it prints on stdout.
- A module states its facts in `@limit` (a bound, with its number), `@cost` (what is billed, and
  when), `@replaces` (which input changes recreate), `@downtime` (when a change interrupts service)
  and `@losesData` (what a delete or replacement loses), one fact per tag. A fact that does not apply
  says so.
- `@limit` also states what the module will never do that a user may want later: a capability, not
  only a number (`aws-lambda-execution` serves through a function URL, so no websockets).
- A module's first paragraph says what it gives its user, naming its notable inputs. It is the
  module's line in octo-mcp's map.
- `{@link X}` resolves only within a package. Across packages, link the site:
  `[ModuleError](/sdk/octo/class/ModuleError)`.

## Types and exports

- A closed set is a literal union, on parameters as well as schemas, never `string`.
- Derive before declaring. No new type that `Parameters`, `ReturnType` or an existing export already
  gives.
- Export only what a consumer cannot derive. Keep an internal class out of `index.ts` rather than
  hiding its methods with `private`.
- Declare the shape of what leaves the process beside the code that writes it, type the writer
  against it, and re-export it from the package's `index.type.ts`. Derive a shape the writer only
  transforms; never restate it.
- `packages/octo` holds no presentation. It emits events for what it did; a label change ships in
  one package, never in octo.

## Output

- Commands never print; listeners do. stdout carries only a command's own output (a lock id,
  `run-action` or `get-response` JSON); every log goes to stderr.
- An action logs through `this.log(diff, message, metadata)`, never `console.log`.
- Stream what a process writes; never buffer it whole, and never drop any of it to save space.

## Errors

- An error a command's journal can record is one of `octo`'s error classes, carrying its subject: in
  `octo` itself, and in code that runs inside a command (modules, resources, actions, the lifecycle
  commands). Code outside `octo` reuses them; a new kind of failure gets its class in `octo`.
- An error no journal records is a plain `Error`: scaffolding commands, the MCP server, listeners, tests.
- An error class is one per failure kind, in its area's `*.error.ts`, extending the area's base error.
- Carry the subject as a readonly field; call `Object.setPrototypeOf(this, X.prototype)` last.
- Messages are short, imperative, and end in `!`: `'Subnet already exists!'`.
- An error class states in `@throws` each kind of failure it is thrown for, one per tag, in general
  words (`When a factory is registered twice.`), never a literal message. A parent never thrown
  itself says so.
- Refuse input only where accepting it breaks something.

## Tests

- Tests catch breakage between releases; do not chase coverage.
- `describe('<Subject> UT')`, one `describe('methodName()')` per method in class order, every `it`
  starting with `should`, errors before happy paths.
- Build fixtures through `TestModuleContainer`, never by hand.
- Test a framework guarantee once, in `octo`, through its public entry point; never again per
  resource.
- An `octo-aws-cdk` e2e asserts inline, never with a snapshot.
- Drive a template suite through `OctoCliUtility`, never through `TestModuleContainer`.

## Secrets

The repository is public, and e2e suites run against a live account.

- Assert on what octo decides, not what the provider returned: a provider-assigned id churns every
  run; the hash ending a resource id does not.
- What must never be committed is a rule under `octo-templates/src/utilities/redaction/rules`.
- Fixtures use account `123456789012` and invented hexadecimal ids. Real values come from a
  gitignored `.env`; the tracked `.env.defaults` documents the key.
- A template tells a generic story; it never mirrors how the Quadnix backend or commons is built.

## Changing code

- Search first. Most "missing" data is already computed and not returned.
- Do not duplicate data that already flows, and do not invent state: every state write is a diff on
  every run.
- Do not build for a future caller.
- Clean cuts over shims. Delete the old path.
- Require our own content to have the right shape and enforce it with a standard or a build check.
  Never write code that copes with our own mistakes: no fallbacks, heuristics or parsing over what we
  author.
- No environment variable for anything `octo.yaml` can express.

## Commits

`<chore|major|minor|patch>(<docs|feat|fix|refactor|release|revert|test>): <package> | <sentence>.`
`.github/jobs/validate-pr-title.job.sh` holds which category may carry which bump.

- `patch` unless told otherwise; never `major` or `minor` unless told.
- One package and one concern per commit. A fix never rides with a refactor.
- The subject is lowercase, ends in a period, and stays under 80 characters. Everything else goes in
  the body, one bullet per part.
- A change ships its doc change in the same commit: `apps/octo-docs` per `DOCUMENTATION-STANDARDS.md`,
  and any file in `AGENTS.md`'s map it makes untrue.
