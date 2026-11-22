import type { NodeSchema, NodeType, UnknownNode } from '../../app.type.js';
import { ContextNodeError, NodeError } from '../../errors/index.js';
import { Dependency, type DependencyRelationship } from '../dependency/dependency.js';
import { type Diff, DiffAction } from '../diff/diff.js';
import type { INode } from './node.interface.js';

/**
 * This is Octo's base class, and all other classes extend from it.
 * It helps provide a common set of methods and properties that is core to Octo.
 *
 * Octo is built as a graph, and this base class can be considered as a generic node.
 * Nodes can have children, and siblings, but only if connected via an edge, called {@link Dependency} here.
 *
 * From this base class, three more base classes are derived,
 * - [Models](/docs/fundamentals/models)
 * - [Resources](/docs/fundamentals/resources)
 * - [Overlays](/docs/fundamentals/overlays)
 *
 * Each of these derived base classes, using the base methods of this class,
 * define their own specific rules on how their graphs should be constructed.
 *
 * @internal
 */
export abstract class ANode<S, T> implements INode<S, T> {
  /**
   * The name of the node.
   * All nodes with same name are of the same category.
   */
  static readonly NODE_NAME: string;

  /**
   * The package of the node.
   */
  static readonly NODE_PACKAGE: string;

  /**
   * The schema of the node.
   */
  static readonly NODE_SCHEMA: NodeSchema<ANode<unknown, unknown>>;

  /**
   * The type of the node.
   */
  static readonly NODE_TYPE: NodeType;

  /**
   * The context of the node.
   * It is a string representation of self that uniquely identifies self in the graph.
   */
  private context: string;

  /**
   * A set of node dependencies with other nodes, represented using a {@link Dependency}.
   */
  private readonly dependencies: Dependency[] = [];

  /**
   * To create self given its serialized representation.
   * - First argument is the serialized representation.
   * - Second argument is the `deReferenceContext()` function to resolve other nodes self depends on.
   */
  static async unSynth(...args: unknown[]): Promise<UnknownNode> {
    if (args.length > 4) {
      throw new Error('Too many args in unSynth()');
    }

    throw new Error('Method not implemented! Use derived class implementation');
  }

  /**
   * @internal
   */
  addChild(
    onField: keyof T | string,
    child: UnknownNode,
    toField: string,
  ): { childToParentDependency: Dependency; parentToChildDependency: Dependency } {
    // A node of a store is frozen.
    for (const node of [this, child]) {
      if (Object.isFrozen(node)) {
        throw new NodeError(`Cannot add to read-only node "${node.getContext()}"!`, node);
      }
    }

    const cIndex = child.dependencies
      .filter((d) => d.isChildRelationship())
      .findIndex((d) => {
        try {
          d.to.getContext();
          this.getContext();
        } catch (error: unknown) {
          if (error instanceof ContextNodeError) {
            return false;
          } else {
            throw error;
          }
        }
        return d.to.getContext() === this.getContext();
      });
    const pIndex = this.dependencies
      .filter((d) => d.isParentRelationship())
      .findIndex((d) => {
        try {
          d.to.getContext();
          child.getContext();
        } catch (error: unknown) {
          if (error instanceof ContextNodeError) {
            return false;
          } else {
            throw error;
          }
        }
        return d.to.getContext() === child.getContext();
      });

    let childToParentDependency: Dependency;
    if (cIndex === -1) {
      childToParentDependency = new Dependency(child, this);
      childToParentDependency.addBehavior(toField, DiffAction.ADD, onField as string, DiffAction.ADD);
      childToParentDependency.addBehavior(toField, DiffAction.ADD, onField as string, DiffAction.UPDATE);
      childToParentDependency.addChildRelationship(toField, onField as string);
      child.dependencies.push(childToParentDependency);
    } else {
      childToParentDependency = child.dependencies[cIndex];
    }

    let parentToChildDependency: Dependency;
    if (pIndex === -1) {
      parentToChildDependency = new Dependency(this, child);
      parentToChildDependency.addBehavior(onField as string, DiffAction.DELETE, toField, DiffAction.DELETE);
      parentToChildDependency.addParentRelationship(onField as string, toField);
      this.dependencies.push(parentToChildDependency);
    } else {
      parentToChildDependency = this.dependencies[pIndex];
    }

    return { childToParentDependency, parentToChildDependency };
  }

  /**
   * @internal
   */
  addFieldDependency(
    behaviors: { forAction: DiffAction; onAction: DiffAction; onField: keyof T | string; toField: keyof T | string }[],
  ): void {
    const index = this.dependencies.findIndex((d) => {
      try {
        d.from.getContext();
        d.to.getContext();
        this.getContext();
      } catch (error: unknown) {
        if (error instanceof ContextNodeError) {
          return false;
        } else {
          throw error;
        }
      }
      return d.from.getContext() === this.getContext() && d.to.getContext() === this.getContext();
    });
    const dependency = index > -1 ? this.dependencies[index] : new Dependency(this, this);
    if (index === -1) {
      this.dependencies.push(dependency);
    }

    for (const behavior of behaviors) {
      if (
        !dependency.hasMatchingBehavior(
          behavior.onField as string,
          behavior.onAction,
          behavior.toField as string,
          behavior.forAction,
        )
      ) {
        dependency.addBehavior(
          behavior.onField as string,
          behavior.onAction,
          behavior.toField as string,
          behavior.forAction,
        );
      }
    }
  }

  /**
   * @internal
   */
  addRelationship(to: UnknownNode): { thisToThatDependency: Dependency } {
    if (Object.isFrozen(this)) {
      throw new NodeError(`Cannot add to read-only node "${this.getContext()}"!`, this);
    }

    const index = this.dependencies.findIndex((d) => {
      try {
        d.to.getContext();
        to.getContext();
      } catch (error: unknown) {
        if (error instanceof ContextNodeError) {
          return false;
        } else {
          throw error;
        }
      }
      return d.getRelationship() === undefined && d.to.getContext() === to.getContext();
    });
    if (index > -1) {
      return { thisToThatDependency: this.dependencies[index] };
    }

    const thisToThatDependency = new Dependency(this, to);
    this.dependencies.push(thisToThatDependency);
    return { thisToThatDependency };
  }

  abstract diff(previous?: T): Promise<Diff[]>;

  abstract diffProperties(previous: T): Promise<Diff[]>;

  /**
   * @internal
   */
  getAncestors(): UnknownNode[] {
    const members: UnknownNode[] = [this];
    const membersProcessed: UnknownNode[] = [];

    while (members.length > 0) {
      const member = members.pop() as UnknownNode;

      // Skip processing an already processed member.
      if (membersProcessed.some((m) => m.getContext() === member.getContext())) {
        continue;
      }

      for (const d of member.dependencies) {
        // If in dependency I am not declared a parent, then d.to is either my parent or has a relationship to me.
        // The behavior of that relationship should be that it must exist for me to exist.
        if (
          !d.isParentRelationship() &&
          d.hasMatchingBehavior(undefined, DiffAction.ADD, undefined, DiffAction.ADD) &&
          !membersProcessed.some((m) => m.getContext() === d.to.getContext())
        ) {
          members.push(d.to);
        }
      }

      membersProcessed.push(member);
    }

    return membersProcessed;
  }

  /**
   * @internal
   */
  getBoundaryMembers(): UnknownNode[] {
    // A store's nodes are frozen, and a graph of their own, so this node's boundary never crosses into one.
    const isSameGraph = (node: UnknownNode): boolean => Object.isFrozen(node) === Object.isFrozen(this);
    const extenders: { descend: boolean; node: UnknownNode }[] = [{ descend: true, node: this }];
    const members: UnknownNode[] = [];
    const parentOf: { [key: string]: string[] } = {};
    // Walked nodes, and whether each was walked down to its children.
    const walked: { [key: string]: boolean | undefined } = {};

    const pushToExtenders = (nodes: UnknownNode[], descend: boolean): void => {
      nodes.filter(isSameGraph).forEach((node) => {
        const context = node.getContext();
        if ((descend && walked[context] === false) || !members.some((m) => m.getContext() === context)) {
          extenders.push({ descend, node });
        }
      });
    };

    while (extenders.length > 0) {
      const { descend, node } = extenders.pop()!;
      const nodeContext = node.getContext();
      if (walked[nodeContext] === true || (walked[nodeContext] === false && !descend)) {
        continue;
      }
      walked[nodeContext] = descend;

      const ancestors = node.getAncestors();

      for (const ancestor of ancestors.filter(isSameGraph)) {
        // Skip processing an already processed ancestor.
        if (members.some((m) => m.getContext() === ancestor.getContext())) {
          continue;
        }
        members.push(ancestor);

        // Check for circular dependencies on ancestor.
        for (const d of ancestor.dependencies) {
          let childContext: string;
          let parentContext: string;
          if (d.isParentRelationship()) {
            childContext = d.to.getContext();
            parentContext = d.from.getContext();
          } else if (d.isChildRelationship()) {
            childContext = d.from.getContext();
            parentContext = d.to.getContext();
          } else {
            // A relationship that is neither parent nor child, will not be reported in circular dependency!
            continue;
          }

          const seen: { [key: string]: boolean } = {};
          const toProcess: string[] = [parentContext];
          while (toProcess.length > 0) {
            const context = toProcess.pop() as string;
            if (seen[context]) {
              throw new NodeError('Found circular dependencies!', this);
            } else {
              seen[context] = true;
            }
            toProcess.push(...(parentOf[context] || []));
          }

          if (!parentOf[childContext]) {
            parentOf[childContext] = [];
            parentOf[childContext].push(parentContext);
          } else if (!parentOf[childContext].some((p) => p === parentContext)) {
            parentOf[childContext].push(parentContext);
          }
        }
      }

      // Walk down only from a node reached through a child edge; a sibling's children stay out.
      if (descend) {
        const children = node.getChildren();
        for (const name in children) {
          pushToExtenders(
            children[name].map((d) => d.to),
            true,
          );
        }
      }

      const siblings = node.dependencies
        .filter((d) => !d.isParentRelationship() && !d.isChildRelationship())
        .map((d) => d.to);
      pushToExtenders(siblings, false);
    }

    return members;
  }

  /**
   * @internal
   */
  getChild(name: string, filters: { key: string; value: any }[] = []): UnknownNode | undefined {
    const dependencies = this.getChildren(name)[name]?.filter((d) => filters.every((c) => d.to[c.key] === c.value));
    if (!dependencies) {
      return undefined;
    }
    if (dependencies.length > 1) {
      throw new NodeError('More than one children found! Use getChildren() instead!', this);
    }
    return dependencies[0].to;
  }

  /**
   * @internal
   */
  getChildren(name?: string): { [key: string]: Dependency[] } {
    return this.dependencies
      .filter((d) => d.isParentRelationship() && (name ? (d.to.constructor as typeof ANode).NODE_NAME === name : true))
      .reduce((accumulator, currentValue) => {
        if (!((currentValue.to.constructor as typeof ANode).NODE_NAME in accumulator)) {
          accumulator[(currentValue.to.constructor as typeof ANode).NODE_NAME] = [];
        }
        accumulator[(currentValue.to.constructor as typeof ANode).NODE_NAME].push(currentValue);
        return accumulator;
      }, {});
  }

  /**
   * @internal
   */
  getContext(): string {
    if (!this.context) {
      const context = this.setContext();
      if (!context) {
        throw new ContextNodeError('Context is unset!', this);
      }
      this.context = context;
    }
    return this.context;
  }

  /**
   * @internal
   */
  getDependencies(to?: UnknownNode): Dependency[] {
    const filters: { key: string; value: string }[] = [];
    if (to) {
      filters.push({ key: 'to', value: to.getContext() });
    }

    return this.dependencies.filter((d) => {
      return filters.every((c) => {
        if (c.key === 'to') {
          return d.to.getContext() === c.value;
        } else {
          return true;
        }
      });
    });
  }

  /**
   * @internal
   */
  getDependency(to: UnknownNode, relationship: DependencyRelationship): Dependency | undefined {
    const index = this.getDependencyIndex(to, relationship);
    return index > -1 ? this.dependencies[index] : undefined;
  }

  /**
   * @internal
   */
  getDependencyIndex(to: UnknownNode, relationship: DependencyRelationship): number {
    return this.dependencies.findIndex(
      (d) =>
        d.from.getContext() === this.getContext() &&
        d.to.getContext() === to.getContext() &&
        d.getRelationship() !== undefined &&
        d.getRelationship()!.type === relationship,
    );
  }

  /**
   * @internal
   */
  getParents(name?: string): { [key: string]: Dependency[] } {
    return this.dependencies
      .filter((d) => d.isChildRelationship() && (name ? (d.to.constructor as typeof ANode).NODE_NAME === name : true))
      .reduce((accumulator, currentValue) => {
        if (!((currentValue.to.constructor as typeof ANode).NODE_NAME in accumulator)) {
          accumulator[(currentValue.to.constructor as typeof ANode).NODE_NAME] = [];
        }
        accumulator[(currentValue.to.constructor as typeof ANode).NODE_NAME].push(currentValue);
        return accumulator;
      }, {});
  }

  /**
   * @internal
   */
  getSiblings(name?: string): { [key: string]: Dependency[] } {
    return this.dependencies
      .filter(
        (d) =>
          // A self-dependency (from === to) only carries field-ordering behaviors (see
          // addFieldDependency); a node is not its own sibling, so exclude it.
          d.to.getContext() !== this.getContext() &&
          !d.isChildRelationship() &&
          !d.isParentRelationship() &&
          (name ? (d.to.constructor as typeof ANode).NODE_NAME === name : true),
      )
      .reduce((accumulator, currentValue) => {
        if (!((currentValue.to.constructor as typeof ANode).NODE_NAME in accumulator)) {
          accumulator[(currentValue.to.constructor as typeof ANode).NODE_NAME] = [];
        }
        accumulator[(currentValue.to.constructor as typeof ANode).NODE_NAME].push(currentValue);
        return accumulator;
      }, {});
  }

  /**
   * @internal
   */
  hasAncestor(node: UnknownNode): boolean {
    const nodeParts = node
      .getContext()
      .split(',')
      .map((p) => p.split('='));

    const ancestors = this.getAncestors();
    return ancestors.some((a) => {
      const ancestorParts = a
        .getContext()
        .split(',')
        .reduce((map, p) => {
          const parts = p.split('=');
          map[parts[0]] = parts[1];
          return map;
        }, {});

      return nodeParts.every((p) => ancestorParts[p[0]] === p[1]);
    });
  }

  /**
   * @internal
   */
  removeDependency(dependencyIndex: number): void {
    if (dependencyIndex > -1 && dependencyIndex < this.dependencies.length) {
      this.dependencies.splice(dependencyIndex, 1);
    }
  }

  /**
   * @internal
   */
  removeRelationship(node: UnknownNode): void {
    for (let i = this.dependencies.length - 1; i >= 0; i--) {
      const dependency = this.dependencies[i];
      if (dependency.to.getContext() === node.getContext()) {
        this.dependencies.splice(i, 1);
      }
    }

    for (let i = node.dependencies.length - 1; i >= 0; i--) {
      const dependency = node.dependencies[i];
      if (dependency.to.getContext() === this.getContext()) {
        node.dependencies.splice(i, 1);
      }
    }
  }

  /**
   * Returns the node's context, the string that names it uniquely in the graph: its own key, then its
   * parent's context, e.g. `region=aws-eu-west-1a,account=123456789012,app=shop`. Octo calls it once and
   * keeps the result.
   */
  abstract setContext(): string | undefined;

  /**
   * Returns the node's schema: the value of every field its schema declares, as it is now. Octo writes
   * it into state and matches it against the schemas modules ask for.
   */
  abstract synth(): S;

  /**
   * @internal
   */
  toJSON(): S {
    return {
      context: this.getContext(),
      ...this.synth(),
    };
  }
}
