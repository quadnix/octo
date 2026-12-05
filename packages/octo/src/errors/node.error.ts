import type { UnknownModel, UnknownNode, UnknownOverlay, UnknownResource } from '../app.type.js';
import type { Dependency, IDependency } from '../functions/dependency/dependency.js';
import type { Diff } from '../functions/diff/diff.js';
import type { ANode } from '../functions/node/node.abstract.js';
import type { Account } from '../models/account/account.model.js';
import type { AResource } from '../resources/resource.abstract.js';

/**
 * Thrown when a {@link Dependency} is given a second relationship, or asked to drop a behavior it does not have.
 *
 * @group Errors/Node
 *
 * @throws When a dependency is given a relationship it already has.
 *
 * @throws When a dependency behavior it does not have is asked for.
 */
export class DependencyError extends Error {
  /**
   * The dependency, as it was when it refused.
   */
  readonly dependency: IDependency;

  /**
   * @param message The error message.
   * @param dependency The dependency that was being changed.
   */
  constructor(message: string, dependency: Dependency) {
    super(message);

    this.dependency = dependency.synth();

    Object.setPrototypeOf(this, DependencyError.prototype);
  }
}

/**
 * Thrown when state cannot be deserialized back into a node, e.g. because it references something no longer in the graph.
 *
 * @group Errors/Node
 *
 * @throws When state names a class whose module the app does not import.
 *
 * @throws When an overlay's anchor, or a resource a link names, is in no state read.
 */
export class NodeUnsynthError extends Error {
  /**
   * What could not be deserialized, such as a node's context.
   */
  readonly subject: string;

  /**
   * @param message The error message.
   * @param subject The node, named by its ID, that could not be deserialized.
   */
  constructor(message: string, subject: string) {
    super(message);

    this.subject = subject;

    Object.setPrototypeOf(this, NodeUnsynthError.prototype);
  }
}

/**
 * Parent error class for all node errors.
 *
 * @group Errors/Node
 *
 * @throws When an anchor is added twice, or a child is added to a read-only node.
 *
 * @throws When a dependency loop is found, or one child is asked for where several exist.
 *
 * @throws When a kind is both a model's and an overlay's, which rules cannot tell apart.
 *
 * @throws When an overlay's class is distinguished by a property holding no plain value.
 */
export class NodeError extends Error {
  /**
   * The context of the node.
   */
  readonly node: string;

  /**
   * @param message The error message.
   * @param node The node the error is about.
   */
  constructor(message: string, node: typeof ANode | typeof AResource | UnknownNode) {
    super(message);

    this.node = (node as unknown as typeof ANode).NODE_NAME || (node.constructor as typeof ANode).NODE_NAME;

    Object.setPrototypeOf(this, NodeError.prototype);
  }
}

/**
 * Thrown when a node's context cannot be derived, which usually means it was never attached to a parent.
 *
 * @group Errors/Node
 *
 * @throws When a node's context is read before it is attached to a parent.
 */
export class ContextNodeError extends NodeError {
  /**
   * @param message The error message.
   * @param node The node whose context could not be derived.
   */
  constructor(message: string, node: UnknownNode) {
    super(message, node);

    Object.setPrototypeOf(this, ContextNodeError.prototype);
  }
}

/**
 * Thrown when a model is used in a way its own rules forbid, e.g. adding a child that already exists.
 *
 * @group Errors/Node
 *
 * @throws When a model is given a child, anchor or member it already has.
 *
 * @throws When models are joined that their rules keep apart, such as an environment and a subnet in different regions.
 */
export class ModelError extends NodeError {
  /**
   * @param message The error message.
   * @param model The model the error is about.
   */
  constructor(message: string, model: UnknownModel) {
    super(message, model);

    Object.setPrototypeOf(this, ModelError.prototype);
  }
}

/**
 * Thrown when an account's credentials cannot be resolved, or have ended.
 *
 * @group Errors/Node
 *
 * @throws When an account has no working credentials.
 *
 * @throws When an account's credentials have ended.
 */
export class AccountCredentialsError extends ModelError {
  /**
   * The id of the account whose credentials failed.
   */
  readonly accountId: string;

  /**
   * @param message The error message.
   * @param account The account whose credentials were checked.
   */
  constructor(message: string, account: Account) {
    super(message, account);

    this.accountId = account.accountId;

    Object.setPrototypeOf(this, AccountCredentialsError.prototype);
  }
}

/**
 * Thrown when an overlay is used in a way its own rules forbid.
 *
 * @group Errors/Node
 *
 * @throws When an overlay is added twice, or something that is not an overlay is added as one.
 *
 * @throws When an overlay's anchor is held by no model, or the overlay belongs to no module.
 */
export class OverlayError extends NodeError {
  /**
   * @param message The error message.
   * @param overlay The overlay the error is about.
   */
  constructor(message: string, overlay: UnknownOverlay) {
    super(message, overlay);

    Object.setPrototypeOf(this, OverlayError.prototype);
  }
}

/**
 * Thrown when a resource is used in a way its own rules forbid, e.g. an immutable property changed.
 *
 * @group Errors/Node
 *
 * @throws When a resource is given properties, parents or changes its own rules refuse, such as updating an immutable property.
 *
 * @throws When something that is not a resource is added as one.
 *
 * @throws When a resource's class names a Terraform type in `destroyLosesData` that the resource renders
 * no block of.
 *
 * @throws When a resource's class is distinguished or located by a property holding no plain value, or
 * by a parent the resource has not exactly one of.
 */
export class ResourceError extends NodeError {
  /**
   * @param message The error message.
   * @param resource The resource the error is about.
   */
  constructor(message: string, resource: typeof AResource | UnknownResource) {
    super(message, resource);

    Object.setPrototypeOf(this, ResourceError.prototype);
  }
}

/**
 * Thrown when a diff cannot be applied back onto a resource, because its field or action is not one the resource knows how to handle.
 *
 * @group Errors/Node
 *
 * @throws When a diff names a field or action the resource cannot apply back.
 */
export class DiffInverseResourceError extends ResourceError {
  /**
   * The diff that could not be applied back.
   */
  readonly diff: ReturnType<Diff['toJSON']>;

  /**
   * @param message The error message.
   * @param resource The resource the diff was being applied to.
   * @param diff The diff that could not be applied.
   */
  constructor(message: string, resource: UnknownResource, diff: Diff) {
    super(message, resource);

    this.diff = diff.toJSON();

    Object.setPrototypeOf(this, DiffInverseResourceError.prototype);
  }
}

/**
 * Thrown when a resource is removed while other resources still depend on it. Carries the children that blocked it.
 *
 * @group Errors/Node
 *
 * @throws When a resource is removed while resources that depend on it remain.
 */
export class RemoveResourceError extends ResourceError {
  /**
   * The ids of the resources that still depend on the removed one.
   */
  readonly childrenResources: string[];

  /**
   * @param message The error message.
   * @param resource The resource that could not be removed.
   * @param childrenResources The resources still depending on it.
   */
  constructor(message: string, resource: UnknownResource, childrenResources: UnknownResource[]) {
    super(message, resource);

    this.childrenResources = childrenResources.map((r) => (r.constructor as typeof ANode).NODE_NAME);

    Object.setPrototypeOf(this, RemoveResourceError.prototype);
  }
}
