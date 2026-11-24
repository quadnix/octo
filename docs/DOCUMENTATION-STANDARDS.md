# Documentation standards

Rules for writing `apps/octo-docs/docs`. Each is an imperative to follow. When a correction to a page
lands, add its rule here in the same change. `apps/octo-docs/README.md` D holds the checks to run
before a page is done.

References: `introduction.mdx` for voice and for an argument page, `getting-started/static-website.mdx`
for a walkthrough. `why-octo.mdx` passed review but is the weaker model: take its shape, not its
sentences.

## Which page to update

A code change ships its doc change in the same commit. Ask first: can a reader see or type what
changed? A key in `octo.yaml`, a CLI command or flag, what a command prints, a file octo writes, a
module or input, a field in a report, an API a module author calls. If not, no page changes. JSDoc
needs nothing here: the API pages are generated from it.

If it did, update the **owner** page. Pages that only **quote** the surface in captured output
change only when that output would come out different, by re-capturing it.

| Changed in `packages/`                                                                                                            | Owner page                                    | Also quotes it                                                                                                                                     |
|-----------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------|
| A key in `octo.yaml` (`octo-v1.schema.json`, `yaml-definition.service.ts`)                                                        | `using-octo/the-definition-file`              | `getting-started/shop-stack`, `getting-started/static-website`, the `techniques/` page owning it                                                   |
| A CLI command, its flags, or what it prints (`octo-build/src/commands`)                                                           | the command's JSDoc (`/sdk/octo-build`)       | `getting-started/the-lifecycle`, `getting-started/installation`, `using-octo/destroying-infrastructure`, `techniques/github-actions-pipeline`      |
| An `octo-aws-cdk` module, its name, or its inputs                                                                                 | the module's JSDoc                            | `getting-started/shop-stack`, every `architectures/` page using it                                                                                 |
| A template in `octo-templates`                                                                                                    | `reference/templates`                         | `getting-started/static-website`                                                                                                                   |
| How the packages are versioned (`nx.json`)                                                                                        | `getting-started/installation`                | `building-modules/publishing-a-library`                                                                                                            |
| `extends` or `stores`                                                                                                             | `using-octo/building-on-other-apps`           | `using-octo/the-definition-file`                                                                                                                   |
| The journal                                                                                                                       | `techniques/events-and-listeners#the-journal` | `getting-started/project-structure`                                                                                                                |
| The validate report (`validate.mode.ts`, `octo-event-listeners`)                                                                  | `using-octo/reading-a-validate-report`        | `getting-started/the-lifecycle`, `getting-started/shop-stack`, `using-octo/troubleshooting`                                                        |
| A state provider or what it writes                                                                                                | `techniques/state-providers`                  | `fundamentals/state`, `getting-started/project-structure`                                                                                          |
| An event or listener                                                                                                              | `techniques/events-and-listeners`             | `using-octo/the-definition-file`                                                                                                                   |
| The rule format, the rules file, or what `check-rules` and a refused `generate` print (`rule.service.ts`, `rules-v1.schema.json`) | `using-octo/writing-rules`                    | `using-octo/the-definition-file`, `/sdk/octo-build`                                                                                                |
| A hook                                                                                                                            | `techniques/hooks`                            | `using-octo/the-definition-file`                                                                                                                   |
| A schema or validation decorator                                                                                                  | `techniques/schema`, `techniques/validation`  | `building-modules/create-a-model`                                                                                                                  |
| Tag resolution (`registerTags`)                                                                                                   | `using-octo/tagging-resources`                | —                                                                                                                                                  |
| The HCL or Terragrunt octo generates (`terraform.service.ts`)                                                                     | `fundamentals/how-octo-works`                 | `getting-started/shop-stack`, `getting-started/static-website`, `building-modules/create-a-module`, `building-modules/create-a-terraform-resource` |
| What a model, resource, module, anchor, overlay, action or dependency *means*                                                     | `fundamentals/<that concept>`                 | `building-modules/<the matching create- page>`                                                                                                     |
| An API a module author calls                                                                                                      | `building-modules/<the matching page>`        | `fundamentals/<that concept>`                                                                                                                      |
| The order of the lifecycle, or what a step does                                                                                   | `getting-started/the-lifecycle`               | `fundamentals/how-octo-works`                                                                                                                      |
| Which files a project holds and commits                                                                                           | `getting-started/project-structure`           | `getting-started/installation`                                                                                                                     |
| What `create-app` writes into a new project                                                                                       | `getting-started/project-structure`           | `getting-started/static-website`                                                                                                                   |
| A user-facing error message                                                                                                       | `using-octo/troubleshooting`                  | —                                                                                                                                                  |
| What a run stopped before its commit leaves, or how one is finished                                                               | `using-octo/recovering-a-failed-run`          | `/sdk/octo-build`, `using-octo/troubleshooting`, `techniques/github-actions-pipeline`                                                              |
| octo-mcp: a tool, the instructions, sign-in, or what the agent reads (`packages/octo-mcp/src`)                                    | `using-octo/working-with-an-agent`            | `getting-started/installation`                                                                                                                     |
| A module's JSDoc tags or the index rules (`@group`, the first paragraph, `@limit`, `@cost`)                                       | `building-modules/documenting-a-module`       | `building-modules/create-a-module`                                                                                                                 |
| A first of its kind in `octo-aws-cdk`, e.g. its first external resource                                                           | `fundamentals/resources`                      | whatever grep finds asserting the old set                                                                                                          |

`introduction.mdx` and `why-octo.mdx` change only when the argument does. When a change fits no row,
grep for the thing you renamed, then add the row.

## The agent's map

octo-mcp ships every page to agents as one whole entry, listed in its sidebar category, and an agent
picks what to read from each entry's line: the page's title and `description`.

- Every page has a `description` in its front matter: one sentence naming the things a reader comes
  for, in the words a reader would look it up by. The build fails without one.
- A page describes one whole thing. A page too long to read whole is split or thinned, never cut.
- A request the map should lead to goes into `packages/octo-mcp/test/knowledge-eval/requests.json`.

## What a page may contain

Every page is one kind:

- **Explanation** (Fundamentals): what a thing is and why it exists, in prose. No API: no class names
  as headings, no signatures, no implementation snippets; link the API page and the Building Modules
  page instead.
- **Task** (Getting Started, Using Octo, Building Modules, Techniques): how to do one thing, in order,
  with only the code the reader types.
- **Reference** (`reference/`): tables, flags, inputs. The only kind that may be exhaustive.
- **Argument** (`introduction.mdx`, `why-octo.mdx`): one worked change, no API.

- Teach the straight path. Every exception must pass one test: does the reader's happy path go wrong
  without it? If yes, one clause at the step where it bites. If no, put it where somebody looks when
  it bites: `using-octo/troubleshooting` for a message, `reference/` for a flag, the API page for a
  contract. Move a detail into JSDoc and link it as `/sdk/octo/class/AResource`; never just delete
  it.
- Read like prose: a paragraph carries one idea from start to finish, no sentence ends abruptly, and
  no paragraph switches subject halfway.
- A consequence you worked out while writing does not earn a paragraph on a page about something
  else. Name it in one sentence at the instruction it follows from, and link the page that owns it.
- Give one approach and commit to it, never a menu of two or three.
- No catalogs on a prose page: show the one the reader uses and link [the API](/sdk) for the rest.
- One fact, one page. Grep for the subject before writing a paragraph; if another page owns it,
  link there.
- `octo.yaml` is the supported surface. An extension point it cannot reach is not documented, even
  where the TypeScript API exposes it.
- A missing capability is documented as missing, in a `:::caution`, with no workaround.
- An admonition carries a fact about Octo, never a disclaimer of the page.
- Architectures (`/architectures`) build one complete architecture end to end from a template the
  e2e suites prove: its whole `octo.yaml`, what it costs, what Octo did.

## The running example

The docs share one example, the shop: an AWS account, a region, a staging environment, a checkout
server, and a receipts bucket checkout reads and writes. Extend it rather than inventing another.

Its values are fixed: app `shop`, account `123456789012`, region `eu-west-1` with Octo region id
`aws-eu-west-1a` and CIDR `10.0.0.0/16`, bucket `shop-receipts` with an `uploads` directory, server
key `checkout`, module ids `app-module`, `account-module`, `region-module`, `receipts-module`,
`checkout-server-module`, and the order queue `ShopQueueServiceModule` under package `@shop`.

`getting-started/static-website.mdx` is the one exception, first in Getting Started, and nothing
depends on it. Another exception needs the same justification: a working result the shop cannot
show, on a page nothing else builds on.

- One example per page, given early and carried through, captured output included.
- A page using the shop re-establishes it in one sentence linked to its diagram.

## The reader

- The audience is wide: a developer, a devops engineer, a CEO, a marketing person. Write for the
  lower end, in situations an expert still recognizes. Assume they know nothing about Octo, know
  infrastructure, and have most likely used Terraform.
- Show their situation (a codebase too large to hold in one head, plans approved without full
  account) as competence under constraint, never as ignorance.
- A page may rely on what every earlier page taught, never on where it sits: no sentence names the
  page before or after, and no "now that installation is done".
- Introduce a term before using it, positively, and link the page that owns it the first time.
- Teach one idea at a time, for understanding, not coverage: a page that teaches one idea well
  beats a page that is complete.

## Openings and shapes

- **The introduction** opens with a definition, in three paragraphs: the problem in the reader's
  current world (the tools they use, what those do well, the gap), then what Octo is and what
  changes because of it (intent is what you write, cloud resources sit behind it, and it lines up
  with the services people talk about), then how it runs and what it leaves alone. It names no
  package, file, class or module of ours, except Octo's own words model, resource and module. No
  declaration of victory, no claim the current way is broken: name the pain as an observation the
  reader recognizes, and let them agree on their own.
- **An argument page** re-establishes the example, names the one change it follows, and works it
  through before any general point: what the change takes today with the real artifacts, what a
  reader cannot learn from them, then Octo's version. A section may add what the standard tool does
  about the problem and where it stops, where that earns its place, never as a template.
- **A concept page** opens with the problem the concept solves, in one paragraph, then the concept.
- **A walkthrough** is three moves: what the reader will have built, how, then the steps. Its first
  sentence names the result in the reader's words, not Octo's machinery. Keep a simple page simple;
  never inflate it into an argument. https://docs.nestjs.com is the model.
- An opening says what the page is about and stops: no summary of the sections, no defending the
  page or its example, no inventory, no commentary about documentation.
- Every noun in an opening is one the reader holds or one the sentence explains.
- When a page's example is narrower than the shop, frame it in one sentence near the top and name
  what it leaves out.
- Scenes and quoted sentences belong in the body, never above the fold.
- No code before the reader has the concept the code shows.

An argument claims only these problems: infrastructure code records consequences, never reasons;
one group holds the whole picture and everyone else copies the nearest example; the request behind
a change is lost once translated into cloud resources; answers to "what is a region here" are
rewritten per company; provider choices spread through every line; nothing can be drawn, diffed or
queried at the level people think in.

## Tone and writing

- A colleague explaining, not a founder pitching: no pride, superlatives, hype or apologies.
- Plain, everyday language. No punchlines, aphorisms, knowing asides, or colour that does no work.
- Explain what the section is about, once. No aside on what it does not turn on, and no circling
  the same idea from three angles.
- Never challenge the reader: no "try to answer this", no rhetorical questions.
- In an argument, describe what teams experience ("teams", "somebody"). In a walkthrough, address the
  reader as "you".
- Never attack the tools the reader uses. Keep limits and non-goals off the introduction.
- Finish the thought: a promise comes with its mechanism and its cost.
- Every claim gets a concrete instance.
- One word per concept. Octo's are model, resource and module; never a friendlier synonym.
- Name the thing exactly: say infrastructure, not "your setup". Where the two vocabularies matter,
  infrastructure components are apps, accounts, regions, environments, servers and services; cloud
  components are networks, subnets, security groups and task definitions.
- Plain hyphens only, never an em or en dash.
- Backticks only for identifiers, file names, commands and code. Bold a term once, where it is
  defined.
- Banned: "load-bearing", "under the hood", "leverage", "seamless", "it's worth noting", "simply",
  "just", "the whole point".
- Vary sentence length; avoid three-item lists in every paragraph and repeated "not X, but Y".
- Wrap prose at 120 columns.
- On a page, the docs are a documentation site, never "the book".

## Structure

- No "Where to go next", "Summary" or "Recap" section. Link a page by its title where the reader
  needs it.
- Headings are one to three plain English words ("Wiring", not "Composition"); the prose underneath
  uses Octo's real word.
- Each section states its problem, then the solution. On an argument page it opens on something that
  happens, not on a property.
- Link to the anchor, not the page.
- Diagrams are mermaid, true to what the modules produce, and say what they leave out.

## Names

- A page's file name is the kebab-case of its title, and its sidebar label is the title. A title
  that will not kebab cleanly is the wrong title. `contributions/` pages set an explicit `slug`.
- Link text that names a page is that page's title. Inline noun links stay lowercase.
- Renaming a page rewrites every link to it in the same change.

## Facts

- Everything on a page is true of `packages/` the day it is written. Check names in the source.
- Sample output comes from running the tool, never typed or adapted from a similar run: link a
  scratch project's `node_modules/@quadnix/*` at the repo's packages and run the lifecycle; run a
  report's input through the renderer in `packages/octo-event-listeners`; take resource ids and
  addresses from the classes that generate them. After an apply, tear down and verify against the
  provider.
- Never run a formatter on a page; write each code block by hand from the source it quotes.
- Count before writing a number.
- A JSON excerpt keeps the real key set and nesting; trim whole entries, never reshape one.
- When two pages describe one mechanism, read both before changing either.
- A first of something in our AWS library, or a removed response, is a prompt to grep the docs for
  the old fact.
- `@quadnix/octo-aws-cdk` is one usable library and a worked example, never part of the framework.
  Watch the verb: "our AWS library contains two region modules", not "Octo ships region modules".
- A validate report's card verb says whether intent is present, not whether it changed; describe the
  per-resource markers as the change.
- Never name a version of anything we publish. Exceptions: third-party floors the reader must meet
  (owned by `getting-started/installation`), the numbering scheme ("one version, released
  together"), and `reference/changelog`.
- State a limit inside the section making the claim, in one clause.

## Instructions

For pages the reader runs.

- Show a file as the reader will find it; where a block shows the finished state, mark the lines
  they change.
- Never print a value guaranteed to fail when copied, such as a globally unique name already taken.
- Name each failure that actually happens at the step where it surfaces, with captured output.
- Say which command first needs credentials, which first changes something, and which stops to ask.
- Say why a step exists, not only what breaks without it.
- Show what a command that changes infrastructure prints, roughly how long it runs, and what to do
  when it stops part way.
- Explain the artifacts in the output you show: two uploads chained by `depends_on` teach a false
  rule under a paragraph about required ordering.

## Redaction

The secrets spec refuses a real account number, credential, IP or provider-assigned id in any
tracked file. Beyond what it catches:

- The account is `123456789012`; a visibly different second account is `999999999999`. Terragrunt's
  own `000000000000` mocks stay as the tool wrote them.
- A provider-assigned id becomes `<prefix>-0123456789abcdef0`.
- Redact IAM ARNs carrying a person's name, account aliases, a `profile` that is not `default`, and
  any bucket name the page does not declare.
- Shorten absolute local paths to the project-relative form, or `/home/you/<project>/...` where the
  tool needs an absolute one.
- Show log lines as `INFO: ...`, without timestamp, pid, or fields repeating the message.
- A page quoting real output says so once, in an admonition naming the redaction.
- Scratch projects and captured files committed beside the docs follow the same rules.

## The fresh-reader review

Read the finished page as somebody who has never seen Octo: a paragraph needing knowledge the page
has not given is name-dropping. Then hand it to an agent told to be a junior engineer, given only the pages before it.
Ask
what it taught, where they stopped following, and what they would look up. Fix where they stumbled,
not what they suggest instead; if the fix is a rule, add it here.
