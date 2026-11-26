# Octo Agent Governance

## Start here

Each file holds one thing, and none repeats another. A fact belongs to exactly one row; the others
link to it.

| File                               | Holds                                                        | Change it when                                              |
|------------------------------------|--------------------------------------------------------------|-------------------------------------------------------------|
| `@README.md`                       | procedures for working on the repo                           | a command, prerequisite, test setup or release step changes |
| `@AGENTS.md`                       | governance: which file holds what, and the workflow          | the workflow or a constraint changes                        |
| `@CLAUDE.md`                       | the harness entry point and autonomy rules                   | autonomy or permission rules change                         |
| `@docs/ARCHITECTURE.md`            | how the repo is designed: its pieces and how they fit        | a package, a boundary, the lifecycle or CI changes          |
| `@docs/CODING-STANDARDS.md`        | rules for writing code                                       | a correction lands, or a rule stops being true              |
| `@docs/DOCUMENTATION-STANDARDS.md` | rules for writing `apps/octo-docs`, and which page to update | a correction to a docs page lands                           |
| `@docs/OPEN-ITEMS.md`              | what is broken: bugs and known defects                       | one is found or fixed                                       |
| `@docs/FEATURE-REQUESTS.md`        | what we mean to build                                        | one is requested or built                                   |
| `<package>/README.md`              | what a maintainer must know before reading that code         | something non-obvious about it changes                      |
| `apps/octo-docs`                   | everything a user reads                                      | a change moves something a user can see or type             |

Read `@docs/CODING-STANDARDS.md` before changing anything under `packages/`, and update every file
above in the same change that makes it untrue.

Every file but `@docs/OPEN-ITEMS.md` and `@docs/FEATURE-REQUESTS.md` says what exists today: never a
plan, an open item, or a pointer to one.

## What this is

Infrastructure as code written as intent: models describe what an app needs, modules turn them into
Terraform, and the user's own Terragrunt applies it. `@docs/ARCHITECTURE.md` explains the pieces.

## Workflow

1. **Plan.** Research `@packages` and `@apps/octo-docs`. Write the plan in chat and wait for
   approval.
2. **Execute.** Follow `@docs/CODING-STANDARDS.md`. Format check, lint and build clean, unit tests
   pass.
3. **Feedback.** Fold every correction into the standard that owns it, if it passes the bar at the
   top of that file; a structural fact goes to `@docs/ARCHITECTURE.md`. Adding or amending a rule
   needs no permission; removing one does.
4. **Submit.** Push the branch and open a PR titled per `@.github/jobs/validate-pr-title.job.sh`.

## Decisions

Write the trade-offs into the relevant doc before asking for a decision. Never ask someone to choose
between options they cannot weigh.

## Verification

Run what `@README.md` prescribes for what you changed. Report the real numbers: if you did not run
something, say so, and never claim a live or e2e run you did not do.
