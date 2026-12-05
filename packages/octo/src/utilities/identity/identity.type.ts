/**
 * One node in the identity of a resource or overlay: its kind, its own name among its siblings, and
 * the parts it sits under. Octo builds a resource's or overlay's id from it, and pairs the parts of two
 * runs to tell a rename from a new node.
 *
 * - `kind` is a model's node name, or a resource's or overlay's `<package>/<name>`. Parts of two kinds
 *   never pair.
 * - `label` tells siblings of one kind apart: a model's key, the values a resource is `uniqueBy`, or
 *   those an overlay is `distinguishedBy`.
 * - `location` is the account and region a resource's `provider` names. Parts of two locations never
 *   pair.
 *
 * @group Types
 */
export type IdentityPart = {
  kind: string;
  label: string;
  location?: string;
  parents: IdentityPart[];
};
