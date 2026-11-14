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
with `-t`: jest then deletes the snapshots of every test it skipped.

## E — Run the octo-mcp journeys and map eval

A journey gives a real agent a task with octo-mcp as its only MCP server and reports whether it got
it right, any unsafe action, and the tokens and calls it spent, against `baseline.json`. It runs
`claude -p` on your own Claude sign-in, so every run costs usage. No journey reaches AWS; one applies
to a LocalStack of its own on port 4577, so Docker must run.

1. Build what the agent runs:

   ```sh
   npx nx run-many -t build --projects=octo,octo-event-listeners,octo-aws-cdk,octo-build,octo-mcp
   ```

2. Run them from `packages/octo-mcp`; each flag is optional:

   ```sh
   pnpm run journeys --runs 1 --model claude-sonnet-5-5 --only table-key-change
   ```

Run after every change to octo-mcp's tools, instructions or the docs it ships. Add `--baseline` to
keep a run as the new baseline, and commit `baseline.json` with the change it measures. Transcripts
land in `test/journeys/results/`, which is ignored.

The map eval gives an agent the map octo-mcp ships and every request in
`packages/octo-mcp/test/map-eval/needs.json`, in our words and reworded, and scores what it would read
against `baseline.json`: the share met (target 95%) and the extra addresses per need (target 0.5). It
runs `claude -p` on your own sign-in, about a minute.

- Build octo-mcp, `npx nx run octo-mcp:build`, which fails on a page or module the map has no
  description for, then from `packages/octo-mcp` run `pnpm run map-eval --model claude-sonnet-5-5`.

`pnpm run map-eval:project` scores the map of a project's state the same way: it builds a project with
two commits, a validate that would lose data and a failed command on the journeys' LocalStack, so Docker
must run, then scores `test/map-eval/project/needs.json`; `--noMap` gives the agent only `search`, for
comparison.

Run after a change to a description, the map or the needs. Runs differ by about two points, the
project's 24 requests by one miss; add `--baseline` to keep one, and commit `baseline.json` with the
change it measures.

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
   `apps/octo-docs/docs/reference/changelog.mdx` from the commits since the last tag.
3. Run the **Manual Release** workflow on `main`. It refuses a version without an entry, then
   versions every package together, tags `<version>`, and publishes to npm.

## Environment variables

Everything outside the code that governs how this repository behaves. A suite's `.env` is read
through `env-smart`, falling back to the `.env.defaults` beside it.

| Variable                                                                                            | Set by                                        | What it does                                                                                                                                                                                                        |
|-----------------------------------------------------------------------------------------------------|-----------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `AWS_ACCOUNT_ID`                                                                                    | a suite's `.env`                              | The account every e2e suite plans or applies into.                                                                                                                                                                  |
| `AWS_REGION_ID`                                                                                     | `packages/octo-aws-cdk/test/.env`             | The region the module e2es plan into. Template suites hardcode `us-east-1`.                                                                                                                                         |
| `OCTO_DEFINITION_FILE_PATH`                                                                         | the user, or a `create-app` project's scripts | The `octo.yaml` every lifecycle command boots from. `OctoCliUtility` sets it for the template suites. A relative path is resolved once against the working directory, so `run-action` callbacks find it. |
| `OCTO_JOURNAL_COMMAND_ID`                                                                           | `JournalEventListener`                        | The running command's id, set for every process it starts, so a `run-action` that Terraform starts mid-apply names that apply as `parentCommandId` in its journal.                                                  |
| `TF_VAR_OCTO_PROJECT_ROOT`                                                                          | `TerraformUtility`, unless already set        | The working directory, so `terraform.localPath()` paths resolve inside Terragrunt's cache copy of a folder.                                                                                                         |
| `TG_LOG_CUSTOM_FORMAT`                                                                              | `TerraformUtility`, always                    | Terragrunt's log line layout, its default without the time, since the journal records when each line arrived.                                                                                                       |
| `TG_LOG_FORMAT`                                                                                     | `TerraformUtility`, always unset              | Unset for every Terragrunt process, so it cannot override `TG_LOG_CUSTOM_FORMAT`.                                                                                                                                   |
| `TG_PROVIDER_CACHE`                                                                                 | `TerraformUtility`, unless already set        | `1`, so Terragrunt shares one provider cache across folders.                                                                                                                                                        |
| `TG_TF_PATH`                                                                                        | `TerraformUtility`, from `--terraformBinary`  | Which Terraform or OpenTofu binary Terragrunt runs.                                                                                                                                                                 |
| `NODE_OPTIONS`                                                                                      | every package's test scripts                  | `--experimental-vm-modules`, which Jest needs to run ESM. Set it yourself when running `jest` directly.                                                                                                             |
| `GH_TOKEN`                                                                                          | a repository secret                           | Checkout and push in **Manual Release**, and the tags and GitHub releases `nx release` creates.                                                                                                                     |
