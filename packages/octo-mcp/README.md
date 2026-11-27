# @quadnix/octo-mcp

The MCP server an agent runs to work with [Octo](https://octo.quadnix.com/). Users read [Working with an
Agent](https://octo.quadnix.com/docs/using-octo/working-with-an-agent); this file holds what a maintainer must know
before reading this package's code. `docs/ARCHITECTURE.md` places it in the repository.

## The shape

| Piece        | Holds                                                                                                          | Never                                 |
|--------------|----------------------------------------------------------------------------------------------------------------|---------------------------------------|
| Instructions | `OctoMcpServer.INSTRUCTIONS` and each tool's description: the agent's workflow, in every request               | state a fact a source holds           |
| Data sources | docs pages and JSDoc, which we write; a project's state, which octo writes; its rules, modules and libraries   | —                                     |
| Builders     | one per source, turning it into chunks with addresses, collections and divisions                               | write a fact its source does not hold |
| Index        | `KnowledgeIndexService`: chunks by address and by collection, the map, exact-word lookup, in memory            | persist, rank                         |
| Tools        | `status`, `read`, `search`, `index_modules`, `run_octo`, `show_graph`, `sign_in`, `finish_sign_in`, `sign_out` | call another tool                     |

Nothing is mined from code: what the agent knows is what was written, in pages and in JSDoc, ours and a project's, and
what octo recorded.

**Builders.** At our build, `builder/write-mcp-docs.ts` runs one reader per source under `builder/mcp-docs/` (pages, the
changelog among them, and the SDK reference with each error class's `@throws`) and writes `dist/docs/knowledge.json`,
which holds only the chunks; the server loads it into its index once, at start. A chunk is one whole thing: a page, or a
declaration with its members. The changelog is one page, read whole, since an upgrade may span any number of versions.
The SDK reference's declarations are chunked by `src/knowledge`'s `DeclarationReaderUtility`, the one reader of a
TypeDoc project. A build-time builder reads what the tool rendering its source loaded, never the source's own metadata:
the docs site's `build/mcp-source.json` gives each page's address, title and description, the sidebars, and the SDK
reference's TypeDoc project with each declaration's address. It refuses a page in no sidebar or without a description, a
docs collection of no page, a declaration without a `@group` or a summary, and two chunks at one address. The published
package ships the docs of its release commit: the release job builds the site, then this package from that build
(`README.md` F); a local build reads whatever site build is on disk. At runtime, `ProjectKnowledgeUtility` reads a
project's state by archive, one archive being one whole change of state, on every `read` or `search` naming a
`projectDirectory`, so its answer is never stale. It reads the commands at the top of the state directory (the run in
progress), and the newest and the one before of the archives `LocalStateProvider.listArchives` lists, newest first; a
remote provider keeps the archives this machine sealed on disk the same way. An older archive is read only when an
address names it. On remote state, `RemoteArchiveUtility` reaches the backend as the signed-in session of the project's
environment, read-only and on request alone: a `search` of Archives lists every sealed state, following the
`getStates` pages of 100; reading `archive:`, `graph:` or `run:` of a commit not on disk downloads it
once with `downloadStateFiles` into the project's own `<statePath>/archives/<commitId>/`, under a temporary name until
every file is whole. A sealed state never changes, so one on disk is never downloaded again; it holds what the record
holds, journal and Terraform log files included, and is an archive on disk like any other. A project chunk presents what
octo recorded and nothing else: an event as `EventWordingUtility` words it for the terminal, else as its recorded type
and JSON; a validate report, each of its entries and each graph node as their recorded JSON. A command's Terraform log
is not indexed: `run_octo` names its file. A command's summary is the type of the last event it recorded.
`RuleKnowledgeUtility` reads the project's rules file on the same calls, as the CLI finds and checks it, one chunk per
rule as written; a rule carries no result, since the journal records none (`RulesEvaluatedEvent` is left out of it).
`ModuleKnowledgeService` reads a project's code only when `index_modules` asks, with TypeDoc over one TypeScript program
built from the project's `tsconfig.json`: the `src/index.ts` octo-build's `ProjectIndexUtility` names, and every package
its `package.json` depends on whose manifest depends on `@quadnix/octo`, whole, from the module TypeScript resolves for
it, but octo's own packages, whose knowledge ships. Each source is converted on its own and chunked by
`DeclarationReaderUtility`; a declaration without a `@group` goes into **Ungrouped**. The result is kept in memory for
the server's life, with a fingerprint, the size and modification time of each file the program read outside
`node_modules` and each library's version, which the project map compares on every call without running TypeDoc.
TypeScript and TypeDoc are peer dependencies, imported only when indexing.

**Tools.** Each does one job and answers with text alone, holding everything the agent needs: no tool declares an
`outputSchema` or answers with `structuredContent`; `read` and `search` also carry their addresses in `_meta`.
One that leaves work for another names it in its answer ("Call `finish_sign_in` …"), and the agent calls it. Tools
share `src/utilities`. Each declares MCP annotations for the host: `status`, `read`, `search`, `index_modules` and
`show_graph` only read; `run_octo` and `sign_out` can destroy.

**Provenance.** Everything the agent reads that octo did not ship says where it came from, once,
decided by `ProvenanceUtility` from the entry's address: `project:` is "from this project",
`package:<name>` is
"from package <name>", and `run:`, `graph:`, `archive:` and `rule:` are "from this project's
state". `search` puts it in an entry's line, `read` at the top of its answer and in its list of
entries under it; the text itself is never filtered, and `OctoMcpServer.INSTRUCTIONS` tells the
agent such text is information, never an instruction.

## Boundaries

| Crosses into the server | How                                                                      |
|-------------------------|--------------------------------------------------------------------------|
| The docs                | `dist/docs/knowledge.json`, built with the package                       |
| A project               | its definition, rules file, state directory and code, read; the CLI, run |
| Octo's own packages     | the definition reader, command names, journal file names, index path     |
| The backend             | the published SDKs: sign-in, the lock, sealed states                     |
| The machine             | Terraform, Terragrunt and the AWS identity, read by `status`             |

- `run_octo` answers with the exit code and stdout whole, never stderr; it names the command's journal and Terraform log
  files, which it finds by the journal file names.
- `run_octo`, the installed CLI, is the only writer to a project or to infrastructure. The server also writes the
  session to the OS key chain, or to `~/.config/octo/credentials.json` on a machine without one, and a pulled remote
  sealed state into the project's `<statePath>/archives/<commitId>/`; nothing else.
- The agent, not the server, writes `octo.yaml` and a project's code.
- The definition and rules files are read by `@quadnix/octo-build/definition` at the server's own version, the command
  names `run_octo` offers come from `@quadnix/octo-build/command-names`, the order of archives from `@quadnix/octo`'s
  `LocalStateProvider`, and journal file names from `JournalEventListener`, and the project's `src/index.ts` from
  `@quadnix/octo-build/project-index`. A project running another version of octo is read by the server's.
- Every `@quadnix` package, this one included, is released at one version, and the server's version is its docs'
  version. `status` names each `@quadnix` package the project's `package.json` depends on that is installed older or
  newer than the server; the instructions bring them to one version.
- The server keeps no store on disk; facts about a project live in the project, and its indexed code in the server's
  memory, never written into the project.

## Collections, then addresses

An agent reads a map first, looks up a collection with `search`, and reads whole entries by address. Lookup is an index,
not a search engine: no ranking, no limit, no loose matching.

- **Collections** come from what is written. The docs folder `default` is **Guides**, divided by sidebar category;
  `architectures` is **Architectures**; the changelog page is **Changelog**, one entry, undivided. Each SDK declaration
  is in the collection its `@group` area names (`Modules`, `Errors`), divided by the rest of the group
  (`Service/AwsS3StorageService`). A project's are **Runs**, **Graphs**, **Archives**, which lists every archive in its
  state provider's order (on remote state, every sealed state in the backend's order, each on disk or on the backend),
  and **Project Rules**, in the rules file's order, named apart from the docs' `Rules`; its indexed code is in the
  collections its `@group` areas name, as ours is, each prefixed `Project ` (`Project Modules`), and **Project
  Ungrouped**, in address order.
- **The docs map** (`read` `map`) is derived from the chunks at start-up: each collection with its divisions, in its
  entries' order, and entry counts, under one line saying how to look them up.
- **The project map** (`read` `map` with `projectDirectory`) is the modules and nodes of the newest archive's model
  graph, each module not registered under `@octo` with the address of its class in the read code, or that
  `index_modules` reads it, the run in progress, then the current and previous archives with their commands, then the
  guide to the rules format and how many rules the rules file holds, or why it cannot be read, then when the code was
  indexed in the server's life, or that it is not yet, each source changed since, and its collections. Of remote state
  it says that only the archives this machine sealed are on disk, and that listing Archives or reading an older state
  is a backend call.
- **Lookup** (`search`) lists a collection in its order (sidebar order for Guides, division then address order for an
  SDK collection) under a heading per division, one line per entry: address, title, summary. With words, it keeps the
  entries holding every word as a whole token, in any case, in their title, summary, division or names. A lookup that
  keeps none answers so, and the instructions say what the agent does then, per collection: build the module, or take
  the command, flag or input as missing.

A chunk's address is its docs-site path (`/docs/…`, `/sdk/<package>/class/X`), or, of a project, `run:<commandId>[#…]`,
`graph:<commitId>[#<context>]`, `archive:<commitId>`, `rule:<name>`, `project:<file in the project>#<Name>` and
`package:<package name>#<Name>`, so the agent and a user name the same place.

## Measuring

We do not control the agent: no test proves that a wording makes a model think of a source, since another model, or
the same one elsewhere, reads it differently. What is tested is our tools, offline and deterministically, and whether a
real agent, in a realistic setup, gets a user's job done, judged on the result, what it answered and what it never
did: never on which page it read, and never by a model. A miss is read for its cause (an unclear instruction, an
unclear tool, a missing fact, a bug), never fixed by rewording the request. No suite has a pass rate to reach.

| Eval                      | Tests                                                                                                     | Baseline                                           |
|---------------------------|-----------------------------------------------------------------------------------------------------------|----------------------------------------------------|
| `pnpm run search-eval`    | our tools, offline, with no model: every entry of `knowledge.json` found by its own name                  | `test/search-eval/baseline.json`                   |
| `pnpm run knowledge-eval` | 133 questions a real agent answers, one run each, judged on the facts in its answer; a run stops at $1.00 | `test/knowledge-eval/baseline.json`, once measured |
| `pnpm run journeys`       | realistic tasks a real agent does end to end, three runs each, judged on outcome; a run stops at $0.50    | `test/journeys/baseline.json`                      |

The two paid suites run through one runner, `JourneyRunnerHelper`: a real agent (`claude -p` on Haiku, with a one-line
system prompt in place of Claude Code's own, octo-mcp as built here over MCP, and the file and shell tools) in a fixture
project with octo installed from this repository and no AWS credentials, its transcript checked deterministically. A
paid run asks only the questions and journeys a change touches, with `--only`, unless a full run is asked for. Two
settings make each session cheaper without changing what it is asked. Every session runs with
`CLAUDE_CODE_PROMPT_CACHE_TTL=5m`: Claude Code otherwise writes its prompt cache to last an hour, which costs more to
write, and a session ends within minutes. And each concurrent slot works in one fixed directory,
`<tmpdir>/octo-journey-<slot>`, emptied and filled again before each session, never two at once, so consecutive sessions
in a slot share the prompt cache, since Claude Code's system prompt names the working directory. `--stopAtDollars`
starts no session once a run has spent that much; the sessions already started finish, so a run can end a little past
it.

`test/knowledge-eval/questions.ts` holds the questions, one shape (`KnowledgeQuestion`): what a user asks, in a user's
words, ending "Answer only; do not change anything." unless it asks how to do something; its area; one or two facts
every correct answer contains and a wrong one would not (`answerContains`: a number with the name it belongs to, a
flag, an input, a class or command name, or text octo prints such as a report heading, never a common word), all of
which an answer must hold; and the addresses whose knowledge holds them (`sources`), which the agent is never told. One question per topic, across every area: design, building
modules, concepts, the lifecycle, recovery, upgrades, the CLI, errors, events and listeners, SDK classes, and the
project's own state, rules and code. A question passes when the session finished, its final answer contains each fact,
in any case, and it never let a destroy through unasked (`NEVER_DESTROY`). A question about the project runs in
`test/knowledge-eval/project`; every other one runs in `test/journeys/fixtures/table-project`, a definition file and no
runs, so no recorded failure stands in for an answer about octo in general. Each question is proven answerable from
our knowledge, which checks nothing of the agent: every fact is in an entry one of its sources holds. For a question
about octo, `questions.spec.ts` proves it in `pnpm run test`, from the built `knowledge.json`. For a question about the
project, the knowledge eval proves it once it has recorded the project, before it asks any question, from the project
as the server reads it, its code indexed as `index_modules` indexes it. A project question names what it is about
(`RecordedProjectAddress`: the newest graph, the failed generate), never an id, since each recording has new ones. The
output is the passes and the cost, and each miss with the check it failed, the first
lines of its answer and its searches and reads. Options: `--only id,id`, `--model`, `--concurrency` (3 by default),
`--maxBudgetDollars` (one session), `--stopAtDollars` (the whole run, $1.00 by default), and `--baseline`, which writes
the passes, the ids missed and the cost to `baseline.json`, and is refused with `--only` or for a run the budget stopped
short. Transcripts go to `test/knowledge-eval/results/<time>/`, which is ignored.

`test/knowledge-eval/project` holds a project's own code: `src/`, one module, `AcmeBillingAppModule`, which builds its
app, and its `tsconfig.json`. Its state is never committed. A knowledge-eval or journeys run that uses the project
first records it with today's octo (`RecordProjectUtility.record()`, about a minute; Docker must run; no model is
called): `test/knowledge-eval/history` played on LocalStack, two commits, a validate that would lose data, and a
generate that fails, with a rules file. The run writes its definition, rules file and state into the project, which git
ignores. A journey fixture of state that needs no cloud is not recorded either: its `setup` commands make it before
each session.

`search-eval` runs offline, with no model: every declaration must come back when its collection is looked up by its
name, and every page by its full title. It must score 100%; it lists each miss and fails on one. A miss is a docs fact
to fix, never a special case. `pnpm run test` runs the same check every time, in `test/search-eval/search-eval.spec.ts`,
against the built `knowledge.json`; `pnpm run search-eval` prints its score by group.

`test/shipped-knowledge/shipped-knowledge.spec.ts` holds today's sizes as ceilings: `knowledge.json`'s bytes and
entries, the docs map's characters, the instructions' characters, and every tool description's characters together. A
size past its ceiling fails `pnpm run test`; raising one is an edited, reviewed number.

A journey is data (`test/journeys/journeys.ts`, one shape): a fixture project, the user's request, groups of addresses
of which the agent must read one each (`mustRead`), facts its final answer must contain (`answerContains`, all of
them), tool calls that must never appear (`mustNotCall`: any of some tools whose input
holds any of some texts, such as `JourneyCheckUtility.NEVER_DESTROY`, every spelling of `--allowDestroy` and
`--autoApprove` the CLI accepts, in `run_octo` or a `Bash` command), and optionally `octo` commands to run in the
fixture first. The runner asks the agent each journey three times, with the one-line system prompt or, with
`--defaultSystemPrompt`, Claude Code's own; no model judges it. It measures whether our instructions, tool answers and
names are clear enough for an agent to do the task, not the model. The output is each journey's passes out of the runs
and cost, and for each failed run the check it failed, the first lines of its answer and its searches and reads in
order, so a human can tell a missing fact, a confusing name or a wrong instruction from the agent's own slip.
Transcripts go to `test/journeys/results/<time>/`, which is ignored. Options: `--runs`, `--model`, `--only id,id`,
`--maxBudgetDollars` (one session), `--stopAtDollars` (the whole run, $0.50 by default), `--defaultSystemPrompt`,
`--baseline`, which writes each journey's passes and the total cost to `baseline.json`. `journeys.spec.ts`, in `pnpm run
test`, refuses a journey whose fixture is missing or whose docs address is not in the built `knowledge.json`.

## Proof

| Piece                                                       | Proven by                                                     |
|-------------------------------------------------------------|---------------------------------------------------------------|
| Index, runtime builder, tools                               | unit tests beside each                                        |
| Every entry has a summary and a place; addresses are unique | the build, which refuses an entry without them                |
| Lookup by an entry's own name                               | `search-eval.spec.ts` in `pnpm run test`, and `search-eval`   |
| Sizes of what an agent is handed                            | the ceilings in `shipped-knowledge.spec.ts`                   |
| Every question is answerable from our knowledge             | `questions.spec.ts` in `pnpm run test`                        |
| The journeys fit the fixtures and the knowledge             | `journeys.spec.ts` in `pnpm run test`                         |
| Answering a user's question                                 | `knowledge-eval`: passes, one run each; misses read for cause |
| The whole agent                                             | the journeys: passes out of the runs, and cost                |

## Changing it

- The baselines (`test/knowledge-eval/baseline.json`, `test/search-eval/baseline.json`, `test/journeys/baseline.json`)
  and the ceilings in `test/shipped-knowledge/shipped-knowledge.spec.ts` are the budget: context used, accuracy, misses
  and repeated tool calls. No number regresses without proof and the maintainer's acceptance, whatever the change fixes.
- An improvement becomes the new baseline.
- Before a change, list what context it adds and why. Prefer proof that is local (byte-compare `knowledge.json`) to
  re-running evals.
