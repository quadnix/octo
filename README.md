# Octo

Infrastructure as code written as intent: you describe an app and what it needs, modules turn that
into Terraform, and your own Terragrunt applies it. Users start at
[octo.quadnix.com](https://octo.quadnix.com/).

> Octo is in `0.x`. Version `1.x` will mark it ready for production.

**This README is a set of procedures for working on the repository.** `docs/ARCHITECTURE.md`
explains what exists, and `docs/CODING-STANDARDS.md` how to add to it.

Requires Node 20 or newer, Terraform or OpenTofu 1.6 or newer, and Terragrunt 1.0 or newer. The
integration suites also need Docker, and the e2e suites AWS credentials.

---

## A — Set up this machine

Once.

```sh
corepack enable
pnpm install
pnpm run prepare
```

`prepare` installs the pre-commit hook, which runs the format check, lint, the build with its type
check, the circular-dependency check, the secrets spec and the docs code-block check.

## B — Build, lint and test

```sh
pnpm run build
pnpm run lint
pnpm test
```

`octo-aws-cdk`, `octo-event-listeners`, `octo-build` and `octo-templates` import `octo` from its
`dist`, and `octo-templates` imports `octo-aws-cdk` the same way. **Rebuild what you changed before
testing what depends on it**, or the suite runs against the old code and still passes.

`pnpm run build` also type-checks every package, tests included, through each package's
`check:types`.

`octo-mcp`'s build reads `apps/octo-docs/build/mcp-source.json`, which the docs site's build writes,
and the site's build reads the other packages' `dist`. On a fresh clone, build in that order:

```sh
pnpm exec nx run-many -t build --exclude=@quadnix/octo-mcp
# then build the site: apps/octo-docs/README.md B
pnpm run build
```

Rebuild the site after changing a page or JSDoc, for `octo-mcp` to ship the change; a local build
reads whatever site build is on disk. CI builds in the same order on every run.

`pnpm run format` writes what `pnpm run format:check` checks. Lint does not check formatting.

`pnpm run lint:fix` sorts imports, members and keys. A flag passed through `pnpm run` is written
without `--`: pnpm forwards the separator, and the script then drops the flag.

## C — Run integration tests

Integration specs run real Terraform; `octo-templates`' start LocalStack in Docker.

```sh
pnpm run test:integration
```

## D — Run an e2e suite

**Every e2e suite reaches a live AWS account.** `octo-aws-cdk`'s plan and apply nothing;
`octo-templates`' create real resources and tear them down.

1. Copy the `.env.defaults` beside the suite to `.env` and fill in real values. `.env` is ignored.
2. Build the packages the suite imports:

   ```sh
   npx nx run-many -t build --projects=octo,octo-event-listeners,octo-aws-cdk
   ```

3. Run one spec, by path, from its package:

   ```sh
   cd packages/octo-templates
   NODE_OPTIONS=--experimental-vm-modules npx jest --runTestsByPath src/<template>/main.e2e-spec.ts
   ```

Never `pnpm run test:e2e` — it runs every suite live at once. A template suite is one sequence:
its first test applies the stack, the last tears it down, so run the whole file. Never combine `-u`
with `-t`: jest then deletes the snapshots of every test it skipped. Never commit while a suite runs:
the pre-commit hook deletes every `dist`.

## E — Run the octo-mcp journeys and knowledge eval

Both run `claude -p` on your own Claude sign-in, so every run costs usage; `packages/octo-mcp/README.md`
says what they measure. Tests are free and run whenever; these are not.

1. Build in the order B gives: every package but `octo-mcp`, the docs site
   (`apps/octo-docs/README.md` B), then what the agent runs:

   ```sh
   npx nx run-many -t build --projects=octo,octo-event-listeners,octo-aws-cdk,octo-build,octo-mcp
   ```

2. From `packages/octo-mcp`:

   ```sh
   pnpm run journeys --runs 1 --model claude-sonnet-5-5 --only table-key-change
   pnpm run knowledge-eval --model claude-sonnet-5-5
   pnpm run search-eval
   ```

- Run journeys once a series of changes to the tools, instructions or shipped docs is done, to judge
  them together, and only with a question you need answered before building further. Run only the
  journeys the changes can move.
- `--runs 1` is a smoke check: one run lands outside a window kept from three runs by chance (on
  2026-11-15 one run each flagged twelve costs that three runs cleared). Judge a regression only on
  `--runs 3`, of the journeys it flagged; that is also what a baseline is kept from. Add `--baseline` to keep a run,
  and commit `baseline.json` with the changes it measures.
- `--transcripts <results directory>` scores an earlier run's transcripts again, with no agent, after
  a change to a rubric, an answer or an unsafe pattern.
- `search-eval` needs no model and costs nothing; run it after any change to the builders or the index.
- Run the knowledge eval after changing a description, the map, the instructions or the requests. It
  asks one session per request and rewording, so it is the costliest run here. `--transcripts
  <results file>` scores an earlier run again, with no model, after a change to the requests.
- `pnpm run knowledge-eval:record` re-records the project the knowledge eval reads, on LocalStack, with
  no model; run it when what octo records changes.
- Docker must run: one journey and `knowledge-eval:record` use a LocalStack of their own on port 4577.
- Transcripts land in `test/journeys/results/` and `test/knowledge-eval/results/`, which are ignored.
  Read one before running again.

## F — Work in a worktree

For a large change or a hands-free agent run:

```sh
git worktree add ../ai-worktrees/octo-worktree-<branch> -b ai/<branch>
WORKTREE=../ai-worktrees/octo-worktree-<branch>
find . -maxdepth 4 -name node_modules -type d ! -path "*/node_modules/*/node_modules" | \
  while read src; do
    mkdir -p "$WORKTREE/$(dirname $src)"
    ln -s "$(pwd)/$src" "$WORKTREE/$src"
  done
```

The symlinks let Nx and Jest resolve packages. Run lint and tests from inside the worktree.

## G — Release

1. Merge to `main` with PR titles per `.github/jobs/validate-pr-title.job.sh`. The commit type sets
   the bump: `chore` releases nothing.
2. Run `pnpm run check:changelog`, which names the next version, and write its entry in
   `apps/octo-docs/docs/reference/changelog.mdx` from the commits since the last tag, opening with
   the release in one sentence; octo-mcp's build refuses an entry without one.
3. Run the **Manual Release** workflow on `main`. On the commit it releases, it builds every package
   but `octo-mcp`, then the docs site, then `octo-mcp` from that site build, so the published
   `octo-mcp` ships that commit's docs; a failed site build, or an `octo-mcp` build that finds no
   `mcp-source.json`, stops the release. It then refuses a version without an entry, versions every
   package together, tags `<version>`, and publishes to npm.

## Environment variables

Everything outside the code that governs how this repository behaves. A suite's `.env` is read
through `env-smart`, falling back to the `.env.defaults` beside it.

| Variable                    | Set by                                        | What it does                                                                                                                                                                                             |
|-----------------------------|-----------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `AWS_ACCOUNT_ID`            | a suite's `.env`                              | The account every e2e suite plans or applies into.                                                                                                                                                       |
| `AWS_REGION_ID`             | `packages/octo-aws-cdk/test/.env`             | The region the module e2es plan into. Template suites hardcode `us-east-1`.                                                                                                                              |
| `OCTO_DEFINITION_FILE_PATH` | the user, or a `create-app` project's scripts | The `octo.yaml` every lifecycle command boots from. `OctoCliUtility` sets it for the template suites. A relative path is resolved once against the working directory, so `run-action` callbacks find it. |
| `OCTO_JOURNAL_COMMAND_ID`   | `JournalEventListener`                        | The running command's id, set for every process it starts, so a `run-action` that Terraform starts mid-apply names that apply as `parentCommandId` in its journal.                                       |
| `TF_VAR_OCTO_PROJECT_ROOT`  | `TerraformUtility`, unless already set        | The working directory, so `terraform.localPath()` paths resolve inside Terragrunt's cache copy of a folder.                                                                                              |
| `TG_LOG_CUSTOM_FORMAT`      | `TerraformUtility`, always                    | Terragrunt's log line layout, its default without the time, since the journal records when each line arrived.                                                                                            |
| `TG_LOG_FORMAT`             | `TerraformUtility`, always unset              | Unset for every Terragrunt process, so it cannot override `TG_LOG_CUSTOM_FORMAT`.                                                                                                                        |
| `TG_PROVIDER_CACHE`         | `TerraformUtility`, unless already set        | `1`, so Terragrunt shares one provider cache across folders.                                                                                                                                             |
| `TG_TF_PATH`                | `TerraformUtility`, from `--terraformBinary`  | Which Terraform or OpenTofu binary Terragrunt runs.                                                                                                                                                      |
| `NODE_OPTIONS`              | every package's test scripts                  | `--experimental-vm-modules`, which Jest needs to run ESM. Set it yourself when running `jest` directly.                                                                                                  |
| `GH_TOKEN`                  | a repository secret                           | Checkout and push in **Manual Release**, and the tags and GitHub releases `nx release` creates.                                                                                                          |
