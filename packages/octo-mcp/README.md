# @quadnix/octo-mcp

The MCP server an agent runs to work with [Octo](https://octo.quadnix.com/). Users read
[Working with an Agent](https://octo.quadnix.com/docs/using-octo/working-with-an-agent); this file holds
what a maintainer must know before reading this package's code. `docs/ARCHITECTURE.md` places it in the repository.

## The shape

| Piece         | Holds                                                                                                                                     | Written by       | Kept current by                                         |
|---------------|-------------------------------------------------------------------------------------------------------------------------------------------|------------------|---------------------------------------------------------|
| Docs pages    | what happens and why, at a high level                                                                                                     | us               | the documentation standard                              |
| JSDoc         | what each declaration is and its facts, at a low level                                                                                    | us               | the coding standard; lint for a module's five fact tags |
| Project state | what happened in a user's app: journal, Terraform log, each run's model graph with intent                                                 | octo, as it runs | it is the record                                        |
| Builder       | `utilities/write-mcp-docs.utility.ts`: pages and JSDoc, error classes with their `@throws`, into `dist/docs/knowledge.json`, with the map | the build        | refuses a missing description                           |
| Index         | `KnowledgeIndex`: chunks by address, a map, SQLite FTS5 search                                                                            | `src/knowledge`  | —                                                       |
| Tools         | `status`, `read`, `search`, `run_octo` (the only writer), `show_graph`, sign-in                                                           | `src/tools`      | the map evals and the journeys                          |

Nothing is mined from code: what the agent knows is what we wrote, in pages and in JSDoc.

## Maps, then addresses

An agent reads a map first and picks the addresses it needs; `search` is for an exact name or message,
and the project's runs. A map is one line per thing, saying what it is; a line is metadata that holds
while the thing it describes is reworded.

- **The docs map** is every sidebar category with its `link.description`, every page with its
  `description` front matter, and every module with the first paragraph of its JSDoc, as TypeDoc summarizes
  it, under the model it implements. The build fails on a missing one; lint refuses a module whose JSDoc names the model
  it implements.
- **The project map** (`read` `map` with `projectDirectory`) is each module of the newest committed graph
  with its `moduleIntent` and its nodes, then the newest runs and commands. A run released without a
  commit, and a validate's counts, are said so on its line.

A chunk's address is its docs-site path (`/docs/…#section`, `/sdk/<package>/class/X`), or, of a
project, `run:<commandId>[#…]` and `graph:<commitId>[#<context>]`, so the agent and a user
name the same place.

## Measuring

Both maps are scored by an agent picking at most three entries per need, against the addresses that
answer it: **met** (every answer group hit) and **extra** (picks answering nothing) per need. The targets
are met ≥ 95% and extra ≤ 0.5. A miss is a description to correct or a need to add; never a keyword.

| Eval                        | Needs                                                       | Baseline                              |
|-----------------------------|-------------------------------------------------------------|---------------------------------------|
| `pnpm run map-eval`         | `test/map-eval/needs.json`, in our words and reworded       | `test/map-eval/baseline.json`         |
| `pnpm run map-eval:project` | `test/map-eval/project/needs.json`, on a LocalStack history | `test/map-eval/project/baseline.json` |
| `pnpm run journeys`         | six tasks a real agent does end to end                      | `test/journeys/baseline.json`         |

Search over the same chunks, with hand-written keywords or with facets (situation, subject, capability),
was measured against the maps and lost; `--noMap` on the project eval repeats the comparison.

## Changing it

- The baselines (`test/map-eval/baseline.json`, `test/journeys/baseline.json`) are the budget. A
  change that moves cost or performance the wrong way is the wrong direction, whatever it fixes.
- Add nothing to the agent's context without a stated reason. Never remove a deliberate behaviour,
  such as reading a page by section, to simplify code.
- Before a change, list what it preserves and what context it adds. Prefer proof that is local
  (byte-compare `knowledge.json`) to re-running evals.
- Facts about a project live in the project: `octo.yaml`, archived with each commit's graph. The
  server keeps no store of its own; its index is built in memory on each call.
