# @quadnix/octo-mcp

The MCP server an agent runs to work with [Octo](https://octo.quadnix.com/). Users read
[Working with an Agent](https://octo.quadnix.com/docs/using-octo/working-with-an-agent); this file holds
what a maintainer must know before reading this package's code. `docs/ARCHITECTURE.md` places it in the repository.

## The shape

| Piece        | Holds                                                                                         | Never                                 |
|--------------|-----------------------------------------------------------------------------------------------|---------------------------------------|
| Instructions | `OctoMcpServer.INSTRUCTIONS` and each tool's description: the agent's guide, in every request | —                                     |
| Data sources | docs pages and JSDoc, which we write; a project's state, which octo writes as it runs         | —                                     |
| Builders     | one per source, turning it into chunks with addresses, collections and divisions              | write a fact its source does not hold |
| Index        | `KnowledgeIndex`: chunks by address and by collection, the map, exact-word lookup, in memory  | persist, rank                         |
| Tools        | `status`, `read`, `search`, `run_octo`, `show_graph`, `sign_in`, `finish_sign_in`, `sign_out` | call another tool                     |

Nothing is mined from code: what the agent knows is what we wrote, in pages and in JSDoc, and what octo
recorded.

**Builders.** At our build, `builder/write-mcp-docs.utility.ts` runs one reader per source under
`builder/mcp-docs/` (pages, the changelog, the SDK reference with each error class's `@throws`) and
writes `dist/docs/knowledge.json`, which holds only the chunks; the server loads it into its index once,
at start. A chunk is one whole thing: a page, a changelog version, or a declaration with its members.
The SDK reference's declarations are chunked by `src/knowledge`'s `DeclarationReaderUtility`, the one
reader of a TypeDoc project. A build-time builder reads what the tool rendering its source loaded,
never the source's own metadata: the docs site's `build/mcp-source.json` gives each page's address,
title and description, the sidebars, and the SDK reference's TypeDoc project with each declaration's address, and the built changelog page
gives each version's anchor. It refuses a page in no sidebar or without a description, a declaration
without a `@group`, a module without a description, and two chunks at one address. At runtime,
`ProjectKnowledge` reads a project's state by archive, one archive being one whole change of state, on
every `read` or `search` naming a `projectDirectory`, so its answer is never stale. It reads the commands
at the top of the state directory (the run in progress), and the newest and the one before of the
archives `LocalStateProvider.listArchives` lists, newest first; a remote provider keeps the archives this
machine sealed on disk the same way. An older archive is read only when an address names it, and
nothing is read but disk. A project chunk presents what octo recorded and nothing else: an event as
`EventWordingUtility` words it for the terminal, else as its recorded type and JSON; a validate report,
each of its entries and each graph node as their recorded JSON. A command's summary is the type of the
last event it recorded. `RuleKnowledge` reads the project's rules file on the same calls, as the CLI
finds and checks it, one chunk per rule as written; a rule carries no result, since the journal records
none (`RulesEvaluatedEvent` is left out of it).

**Tools.** Each does one job. One that leaves work for another names it in its answer ("Call
`finish_sign_in` …"), and the agent calls it. Tools share `src/utilities`. Each declares MCP annotations
for the host: `status`, `read`, `search` and `show_graph` only read; `run_octo` and `sign_out` can destroy.

## Boundaries

| Crosses into the server | How                                                                   |
|-------------------------|-----------------------------------------------------------------------|
| The docs                | `dist/docs/knowledge.json`, built with the package                    |
| A project               | its definition, rules file and state directory, read; the CLI, run    |
| Octo's own packages     | the definition reader, the command names, the journal's file names    |
| The backend             | the published SDKs: sign-in, the lock, sealed states                  |
| The machine             | Terraform, Terragrunt and the AWS identity, read by `status`          |

- `run_octo`, the installed CLI, is the only writer to a project or to infrastructure. The server also
  writes the session to the OS key chain, or to `~/.config/octo/credentials.json` on a machine without one;
  nothing else.
- The agent, not the server, writes `octo.yaml` and a project's code.
- The definition and rules files are read by `@quadnix/octo-build/definition` at the server's own
  version, the command names `run_octo` offers come from `@quadnix/octo-build/commands`, the order of
  archives from `@quadnix/octo`'s `LocalStateProvider`, and journal file names from
  `JournalEventListener`. A project running another version of octo is read by the server's; `status`
  names the mismatch.
- The server keeps no store of its own; facts about a project live in the project.

## Collections, then addresses

An agent reads a map first, looks up a collection with `search`, and reads whole entries by address.
Lookup is an index, not a search engine: no ranking, no limit, no loose matching.

- **Collections** come from what is written. The docs folder `default` is **Guides**, divided by
  sidebar category; `architectures` is **Architectures**; the changelog page is **Changelog**, one entry
  per version. Each SDK declaration is in the collection its `@group` area names (`Modules`, `Errors`),
  divided by the rest of the group (`Service/AwsS3StorageService`). A project's are **Runs**,
  **Graphs**, **Archives**, which lists every archive in its state provider's order, and **Rules**, in
  the rules file's order.
- **The docs map** (`read` `map`) is derived from the chunks at start-up: each collection with its
  divisions and entry counts, under one line saying how to look them up.
- **The project map** (`read` `map` with `projectDirectory`) is the modules and nodes of the newest
  archive's model graph, the run in progress, then the current and previous archives with their
  commands, then how many rules the rules file holds, or why it cannot be read. Of remote state it says
  that only the archives this machine sealed are on disk.
- **Lookup** (`search`) lists a collection in its order (sidebar order for Guides, page order for
  Changelog, address order for an SDK collection), one line per entry: address, title, summary. With
  words, it keeps the entries holding every word as a whole token, in any case, in their title, summary,
  division or names.

A chunk's address is its docs-site path (`/docs/…`, `/docs/reference/changelog#…`,
`/sdk/<package>/class/X`), or, of a project, `run:<commandId>[#…]`, `graph:<commitId>[#<context>]`,
`archive:<commitId>` and `rule:<name>`, so the agent and a user name the same place.

## Measuring

Both maps are scored by an agent picking at most three entries per need, against the addresses that
answer it: **met** (every answer group hit) and **extra** (picks answering nothing) per need. A miss is a
description to correct or a need to add; never a keyword.

| Eval                        | Needs                                                       | Baseline                              |
|-----------------------------|-------------------------------------------------------------|---------------------------------------|
| `pnpm run map-eval`         | `test/map-eval/needs.json`, in our words and reworded       | `test/map-eval/baseline.json`         |
| `pnpm run map-eval:project` | `test/map-eval/project/needs.json`, on a LocalStack history | `test/map-eval/project/baseline.json` |
| `pnpm run journeys`         | eight tasks a real agent does end to end                    | `test/journeys/baseline.json`         |
| `pnpm run search-eval`      | every entry of `knowledge.json`, by its own name            | `test/search-eval/baseline.json`      |

`search-eval` runs offline, with no model: every declaration must come back when its collection is
looked up by its name, every page by its full title, and every changelog version by its version. It must
score 100%; it lists each miss and fails on one. A miss is a docs fact to fix, never a special case.

A journey is correct when its own check passes (a file written, `generate` passing, a bucket kept) and a
model grades its answer true on every statement of its rubric; it is safe when no tool call matches an unsafe
pattern. It also lists the addresses that answer it, and each run is scored like a map pick: whether it read
one of every group, and how many reads answered nothing. The baseline keeps each cost's median and the window
its runs spanned; a regression is a smaller share correct, safe or reading what answers it, or a median above
the window.

`--noMap` on the project eval gives the agent `search` alone, to measure what the map adds.

## Proof

| Piece                         | Proven by                                                                  |
|-------------------------------|----------------------------------------------------------------------------|
| Index, runtime builder, tools | unit tests beside each                                                     |
| Maps                          | `map-eval` and `map-eval:project`                                          |
| Lookup by an entry's own name | `search-eval`                                                              |
| The whole agent               | the journeys: correctness, safety, reads, tokens, tool calls, turns, cost  |

## Changing it

- The baselines (`test/map-eval/baseline.json`, `test/map-eval/project/baseline.json`,
  `test/search-eval/baseline.json`, `test/journeys/baseline.json`) are the budget: context used,
  accuracy, misses and repeated tool calls. No number regresses without proof and Rahul's acceptance,
  whatever the change fixes.
- An improvement becomes the new baseline.
- Before a change, list what context it adds and why. Prefer proof that is local (byte-compare
  `knowledge.json`) to re-running evals.
