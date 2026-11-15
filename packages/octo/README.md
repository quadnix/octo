# @quadnix/octo

The base framework of [Octo](https://octo.quadnix.com/). Users read the site; this file holds what a
maintainer must know before reading this package's code. `docs/ARCHITECTURE.md` places it in the
repository.

## Resource scope

A module author names a resource with a `localResourceId`, unique within its **scope**: the models
above the node whose action created it. Octo appends a short hash of the scope to form the
`resourceId`, unique across the app.

```
table "accounts" in region us-east-1   →  dynamodb-accounts-3c1f9e
table "accounts" in region eu-west-1   →  dynamodb-accounts-a84d20
```

`TransactionService.getResourceScope()` derives the scope. It is held statically while a model action
runs (`AResource.runInScope()`), so **only one model action may run at a time**.

## The journal

The journal records how state got where it is: each command's events, its Terraform output, and a
copy of each state file it overwrote. It exists when `octo.yaml` lists `JournalEventListener`, which
only creates files; `StateManagementService` decides whether a lock may be taken over them, and the
state provider archives them into `.octo/archives/<commitId>/` when the lock is released. Each of the
three documents its part.
