# @quadnix/octo

The base framework of [Octo](https://octo.quadnix.com/). Users read the site; this file holds what a
maintainer must know before reading this package's code. `docs/ARCHITECTURE.md` places it in the
repository.

## Resource identity

Octo builds every `resourceId` and `overlayId`; no author writes one. An id is the node name and a hash
of the node's **identity** (`IdentityPart`): its kind, the identity of the node whose action created it
(that node included), the values its class is `uniqueBy` (each `{ parent }` entry adds that parent's
identity), and the account and region its `provider` names. A model's identity is its node name and key
under the identities of its parents.

```
vpc of region "prod", account 123456789012   →  vpc-1a2b3c4d
the same vpc after the region is renamed      →  vpc-5e6f7a8b, moved from vpc-1a2b3c4d
```

`IdentityUtility.ofNode()` builds the identity a model action's resources sit under. It is held
statically while the action runs (`AResource.runInScope()`), so **only one model action may run at a
time**. A resource read from state, or a test resource of fixed id, takes its id through
`AResource.withIdentity()` before its `new`.

`IdentityUtility.pair()` decides, at generate and at commit, which committed resource each new one
took over (`TransactionService.getResourcePairs()`): renamed nodes are settled from the root down, and
one node of a kind left and one gained under the same parents is a rename, so a changed `uniqueBy`
value is a move and a changed provider value is a delete and an add. More than one is a
`RenameTransactionError`. A terraform resource taking over another is a `moved` block; an external
one is a successor.

## The journal

The journal records how state got where it is: each command's events, its Terraform output, and a
copy of each state file it overwrote. It exists when `octo.yaml` lists `JournalEventListener`, which
only creates files; `StateManagementService` decides whether a lock may be taken over them, and the
state provider archives them into `.octo/archives/<commitId>/` when the lock is released. Each of the
three documents its part.
