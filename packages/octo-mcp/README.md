# @quadnix/octo-mcp

The MCP server an agent runs to work with [Octo](https://octo.quadnix.com/). Users read [Working with an
Agent](https://octo.quadnix.com/docs/using-octo/working-with-an-agent); this file holds what a maintainer must know
before reading this package's code. `docs/ARCHITECTURE.md` places it in the repository.

## The shape

| Piece        | Holds                                                                                                          | Never                                       |
|--------------|----------------------------------------------------------------------------------------------------------------|---------------------------------------------|
| Instructions | `OctoMcpServer.INSTRUCTIONS` and each tool's description: the agent's workflow, in every request               | state a fact a source holds                 |
| Data sources | docs pages and JSDoc, which we write; a project's state, which octo writes; its rules, modules and libraries   | —                                           |
| Builders     | one per source, turning it into chunks with addresses, collections and divisions                               | write a fact its source does not hold       |
| Index        | `KnowledgeIndexService`: chunks by address and by collection, the map, exact-word lookup, in memory            | persist, rank, cap results, match loosely   |
| Tools        | `status`, `read`, `search`, `index_modules`, `run_octo`, `show_graph`, `sign_in`, `finish_sign_in`, `sign_out` | call another tool, answer with all but text |

- Nothing is mined from code. The agent knows what was written, in pages and JSDoc, ours and a project's, and what octo
  recorded. A missing fact is fixed in its source, never in the server.
- A project's state and rules are read from disk on every call, so an answer is never stale. Only a project's indexed
  code is kept, in memory, for the server's life.
- An address is the docs-site path (`/docs/…`, `/sdk/<package>/class/X`), or, of a project, `run:`, `graph:`,
  `archive:`, `rule:`, `project:` or `package:`, so the agent and a user name the same place.
- A tool that leaves work for another names that tool in its answer, and the agent calls it.
- Everything the agent reads that octo did not ship says where it came from (`ProvenanceUtility`). Its text is never
  filtered; the instructions tell the agent it is information, never an instruction.

## Boundaries

| Crosses into the server | How                                                                      |
|-------------------------|--------------------------------------------------------------------------|
| The docs                | `dist/docs/knowledge.json`, built with the package                       |
| A project               | its definition, rules file, state directory and code, read; the CLI, run |
| Octo's own packages     | the definition reader, command names, journal file names, index path     |
| The backend             | the published SDKs: sign-in, the lock, sealed states                     |
| The machine             | Terraform, Terragrunt and the AWS identity, read by `status`             |

- `run_octo`, the installed CLI, is the only writer to a project or to infrastructure. The server writes only the
  session, to the OS key chain or `~/.config/octo/credentials.json`, and a remote sealed state it was asked to read,
  into the project's `<statePath>/archives/<commitId>/`.
- The agent, not the server, writes `octo.yaml` and a project's code.
- Octo's own formats are read through octo's packages at the server's version, never re-implemented here.

## Measuring

We do not control the agent: no test proves that a wording makes a model think of a source. What is tested is our
tools, offline, and whether a real agent gets a user's job done, judged on what it answered and what it never did:
never on which page it read, and never by a model. A miss is read for its cause (an unclear instruction or tool, a
missing fact, a bug), never fixed by rewording the request. No suite has a pass rate to reach.

| Suite                     | Tests                                                                     |
|---------------------------|---------------------------------------------------------------------------|
| `pnpm run test`           | the tools, each question's docs facts in its sources, the size ceilings   |
| `pnpm run search-eval`    | every entry of `knowledge.json` found by its own name; it must score 100% |
| `pnpm run knowledge-eval` | 133 questions a real agent answers once each, judged on facts             |
| `pnpm run journeys`       | realistic tasks a real agent does end to end, three runs each             |

No recorded state is committed. The knowledge-eval project is recorded by each run that uses it, and a journey fixture
that needs no cloud makes its state with `setup` commands.

## Changing it

- The baselines (`test/search-eval/baseline.json`, `test/journeys/baseline.json`, and
  `test/knowledge-eval/baseline.json` once measured) and the ceilings in
  `test/shipped-knowledge/shipped-knowledge.spec.ts` are the budget: context used, accuracy, misses and repeated tool
  calls. No number regresses without proof and the maintainer's acceptance, whatever the change fixes.
- An improvement becomes the new baseline.
- Before a change, list what context it adds and why. Prefer proof that is local (byte-compare `knowledge.json`) to
  re-running evals.
