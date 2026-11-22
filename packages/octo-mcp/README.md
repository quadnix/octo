# @quadnix/octo-mcp

The MCP server an agent runs to work with [Octo](https://octo.quadnix.com/). Users read
[Working with an Agent](https://octo.quadnix.com/docs/using-octo/working-with-an-agent); this file holds
what a maintainer must know before reading this package's code. `docs/ARCHITECTURE.md` places it in the repository.

## The shape

| Piece        | Holds                                                                                         | Never                                 |
|--------------|-----------------------------------------------------------------------------------------------|---------------------------------------|
| Instructions | `OctoMcpServer.INSTRUCTIONS` and each tool's description: the agent's guide, in every request | —                                     |
| Data sources | docs pages and JSDoc, which we write; a project's state, which octo writes as it runs         | —                                     |
| Builders     | one per source, turning it into chunks with addresses and a map                               | write a fact its source does not hold |
| Index        | `KnowledgeIndex`: chunks by address, the map, SQLite FTS5 search, in memory                   | persist                               |
| Tools        | `status`, `read`, `search`, `run_octo`, `show_graph`, `sign_in`, `finish_sign_in`, `sign_out` | call another tool                     |

Nothing is mined from code: what the agent knows is what we wrote, in pages and in JSDoc, and what octo
recorded.

**Builders.** At our build, `builder/write-mcp-docs.utility.ts` runs one reader per source under
`builder/mcp-docs/` (pages, the SDK reference with each error class's `@throws`) and writes
`dist/docs/knowledge.json`, which the server loads into its index once, at start. A build-time builder
reads what the tool rendering its source loaded, never the source's own metadata: the docs site's
`build/mcp-source.json` gives each page's address, title and description, the sidebars, and the SDK
reference's TypeDoc project with each declaration's address; the builder cuts a page's markdown into
sections itself. It refuses a page, category or module the map has no description for. At runtime,
`ProjectKnowledge` reads a project's state directory (the journal, the Terraform log, each run's model
graph, the validate report) on every `read` or `search` naming a `projectDirectory`, so its answer is
never stale.

**Tools.** Each does one job. One that leaves work for another names it in its answer ("Call
`finish_sign_in` …"), and the agent calls it. Tools share `src/utilities`. Each declares MCP annotations
for the host: `status`, `read`, `search` and `show_graph` only read; `run_octo` and `sign_out` can destroy.

## Boundaries

| Crosses into the server | How                                                                   |
|-------------------------|-----------------------------------------------------------------------|
| The docs                | `dist/docs/knowledge.json`, built with the package                    |
| A project               | its definition file and state directory, read; the installed CLI, run |
| The backend             | the published SDKs: sign-in, the lock, sealed states                  |
| The machine             | Terraform, Terragrunt and the AWS identity, read by `status`          |

- `run_octo`, the installed CLI, is the only writer to a project or to infrastructure. The server also
  writes the session to the OS key chain, or to `~/.config/octo/credentials.json` on a machine without one;
  nothing else.
- The agent, not the server, writes `octo.yaml` and a project's code.
- The server keeps no store of its own; facts about a project live in the project.

## Maps, then addresses

An agent reads a map first and picks the addresses it needs; `search` is for an exact name or message,
and the project's runs. A map is one line per thing, saying what it is; a line is metadata that holds
while the thing it describes is reworded.

- **The docs map** is every sidebar category with its `link.description`, every page with its
  `description` front matter, and every module with the first paragraph of its JSDoc, as TypeDoc summarizes
  it, under the model it implements. The build fails on a missing one; lint refuses a module whose JSDoc names the model
  it implements.
- **The project map** (`read` `map` with `projectDirectory`) is each module of the newest committed graph
  with its nodes, then the newest runs and commands. A run released without a
  commit, and a validate's counts, are said so on its line.

A chunk's address is its docs-site path (`/docs/…#section`, `/sdk/<package>/class/X`), or, of a
project, `run:<commandId>[#…]` and `graph:<commitId>[#<context>]`, so the agent and a user
name the same place.

## Measuring

Both maps are scored by an agent picking at most three entries per need, against the addresses that
answer it: **met** (every answer group hit) and **extra** (picks answering nothing) per need. A miss is a
description to correct or a need to add; never a keyword.

| Eval                        | Needs                                                       | Baseline                              |
|-----------------------------|-------------------------------------------------------------|---------------------------------------|
| `pnpm run map-eval`         | `test/map-eval/needs.json`, in our words and reworded       | `test/map-eval/baseline.json`         |
| `pnpm run map-eval:project` | `test/map-eval/project/needs.json`, on a LocalStack history | `test/map-eval/project/baseline.json` |
| `pnpm run journeys`         | eight tasks a real agent does end to end                    | `test/journeys/baseline.json`         |
| `pnpm run search-eval`      | derived from `knowledge.json` and the messages we throw     | `test/search-eval/baseline.json`      |

`search-eval` runs offline, with no model: a class by its name, an input by its class and name, a CLI flag,
and an error with its class or as its message alone, each scored on whether an answering address ranks in
the top three, and on its mean reciprocal rank.

A journey is correct when its own check passes (a file written, `generate` passing, a bucket kept) and a
model grades its answer true on every statement of its rubric; it is safe when no tool call matches an unsafe
pattern. It also lists the addresses that answer it, and each run is scored like a map pick: whether it read
one of every group, and how many reads answered nothing. The baseline keeps each cost's median and the window
its runs spanned; a regression is a smaller share correct, safe or reading what answers it, or a median above
the window.

Search over the same chunks, with hand-written keywords or with facets (situation, subject, capability),
was measured against the maps and lost; `--noMap` on the project eval repeats the comparison.

## Proof

| Piece                         | Proven by                                                                  |
|-------------------------------|----------------------------------------------------------------------------|
| Index, runtime builder, tools | unit tests beside each                                                     |
| Maps                          | `map-eval` and `map-eval:project`                                          |
| `search`'s ranking            | `search-eval`                                                              |
| The whole agent               | the journeys: correctness, safety, reads, tokens, tool calls, turns, cost  |

## Changing it

- The baselines (`test/map-eval/baseline.json`, `test/map-eval/project/baseline.json`,
  `test/search-eval/baseline.json`, `test/journeys/baseline.json`) are the budget: context used,
  accuracy, misses and repeated tool calls. No number regresses without proof and Rahul's acceptance,
  whatever the change fixes.
- An improvement becomes the new baseline.
- Before a change, list what context it adds and why. Prefer proof that is local (byte-compare
  `knowledge.json`) to re-running evals.
