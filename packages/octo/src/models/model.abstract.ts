import {
  type Constructable,
  MatchingAnchor,
  MatchingModel,
  MatchingResource,
  NodeType,
  type ObjectKeyValue,
  type UnknownAnchor,
  type UnknownModel,
  type UnknownOverlay,
} from '../app.type.js';
import { NodeError, SchemaError, ValidationTransactionError } from '../errors/index.js';
import { Container } from '../functions/container/container.js';
import { Diff, DiffAction } from '../functions/diff/diff.js';
import { ANode } from '../functions/node/node.abstract.js';
import { getSchemaInstance } from '../functions/schema/schema.js';
import type { AAnchor } from '../overlays/anchor.abstract.js';
import type { BaseAnchorSchema } from '../overlays/anchor.schema.js';
import type { AOverlay } from '../overlays/overlay.abstract.js';
import type { BaseOverlaySchema } from '../overlays/overlay.schema.js';
import type { AResource } from '../resources/resource.abstract.js';
import type { BaseResourceSchema } from '../resources/resource.schema.js';
import { InputService } from '../services/input/input.service.js';
import { SchemaTranslationService } from '../services/schema-translation/schema-translation.service.js';
import { DiffUtility } from '../utilities/diff/diff.utility.js';
import type { IModel } from './model.interface.js';

/**
 * The base class of every model - the nodes that describe your infrastructure as *intent*,
 * before any cloud resource is involved.
 *
 * You rarely extend `AModel` directly. Extend one of the base models Octo ships - {@link App},
 * {@link Region}, {@link Server}, and so on - so that the rest of the ecosystem knows what your
 * model is. `AModel` is where the behavior common to all of them lives: anchors, and the queries a
 * module uses to find what other modules have already built.
 *
 * @group Models
 *
 * @see Definition of [Models](/docs/fundamentals/models).
 */
export abstract class AModel<S, T extends UnknownModel> extends ANode<S, T> implements IModel<S, T> {
  /**
   * Whether the node creates no resources, so its diffs need no action of its own.
   */
  static readonly CREATES_NOTHING: boolean;

  /**
   * The anchors attached to this model, whether declared on it or borrowed from another model.
   */
  readonly anchors: (MatchingAnchor<BaseAnchorSchema> | UnknownAnchor)[] = [];

  /**
   * @internal
   */
  static override async unSynth(...args: unknown[]): Promise<UnknownModel> {
    if (args.length > 4) {
      throw new Error('Too many args in unSynth()');
    }

    throw new Error('Method not implemented! Use derived class implementation');
  }

  /**
   * To attach an {@link AAnchor} to this model.
   * An anchor is only added once - re-adding the same anchor, identified by its ID and parent, throws.
   */
  addAnchor(anchor: MatchingAnchor<BaseAnchorSchema> | UnknownAnchor): void {
    const existingAnchor =
      anchor instanceof MatchingAnchor
        ? this.getAnchor(anchor.getActual().anchorId, anchor.getActual().getParent())
        : this.getAnchor(anchor.anchorId, anchor.getParent());
    if (existingAnchor) {
      throw new NodeError('Anchor already exists!', this);
    } else {
      this.anchors.push(anchor);
    }
  }

  /**
   * @internal
   */
  deriveDependencyField(): string | undefined {
    if (
      (this.constructor as typeof ANode).NODE_NAME === 'app' &&
      !this.getDependencies().some((d) => d.isChildRelationship())
    ) {
      return 'name';
    } else if ((this.constructor as typeof ANode).NODE_TYPE === NodeType.OVERLAY) {
      return 'overlayId';
    }

    return this.getDependencies()
      .find((d) => d.getRelationship() !== undefined)
      ?.getRelationship()!.onField;
  }

  /**
   * @internal
   */
  override async diff(): Promise<Diff[]> {
    const diffs: Diff[] = [];

    const field = this.deriveDependencyField();
    if (!field) {
      throw new NodeError('Cannot derive dependency field!', this);
    }

    const currentChildrenByModels = this.getChildren();
    for (const modelName of Object.keys(currentChildrenByModels)) {
      const previousChildren = [];
      const currentChildren = currentChildrenByModels[modelName].map((d) => d.to);
      const field = currentChildrenByModels[modelName][0].getRelationship()!.toField;
      const childrenDiffs = await DiffUtility.diffNodes(previousChildren, currentChildren, field as string);
      diffs.push(...childrenDiffs);
    }

    const currentSiblingsByModels = this.getSiblings();
    for (const modelName of Object.keys(currentSiblingsByModels)) {
      const currentSiblings = currentSiblingsByModels[modelName];

      for (const cd of currentSiblings) {
        // Skip OVERLAY sibling, since overlays are diffed separately.
        if ((cd.to.constructor as typeof ANode).NODE_TYPE === NodeType.OVERLAY) {
          continue;
        }

        diffs.push(new Diff(this, DiffAction.ADD, 'sibling', cd.to));
      }
    }

    // Add model.
    diffs.push(new Diff(this, DiffAction.ADD, field, this[field]));

    // Diff model properties.
    const propertyDiffs = await this.diffProperties();
    diffs.push(...propertyDiffs);

    return diffs;
  }

  /**
   * @internal
   */
  override async diffProperties(): Promise<Diff[]> {
    return [];
  }

  /**
   * To get an attached anchor by its ID.
   *
   * @param anchorId The ID of the anchor.
   * @param parent The model that declared the anchor. Defaults to self.
   */
  getAnchor(anchorId: string, parent?: UnknownModel): UnknownAnchor | undefined {
    const index = this.getAnchorIndex(anchorId, parent);
    if (index === -1) {
      return undefined;
    }

    const anchor = this.anchors[index];
    if (anchor instanceof MatchingAnchor) {
      return anchor.getActual();
    } else {
      return anchor;
    }
  }

  /**
   * The position of an attached anchor in {@link AModel.anchors}, or `-1` when it is not attached.
   *
   * @param anchorId The ID of the anchor.
   * @param parent The model that declared the anchor. Defaults to self.
   */
  getAnchorIndex(anchorId: string, parent?: UnknownModel): number {
    return this.anchors.findIndex((a) => {
      if (a instanceof MatchingAnchor) {
        return (
          a.getActual().anchorId === anchorId &&
          a.getActual().getParent().getContext() === (parent || this).getContext()
        );
      } else {
        return a.anchorId === anchorId && a.getParent().getContext() === (parent || this).getContext();
      }
    });
  }

  /**
   * To get all attached anchors, narrowed by anchor class and/or by the value of their properties.
   *
   * @param filters Each filter is a property `key` the anchor must carry with the given `value`.
   * @param types The anchor classes to keep. An empty list keeps every class.
   */
  getAnchors(
    filters: { key: string; value: unknown }[] = [],
    types: Constructable<MatchingAnchor<BaseAnchorSchema> | UnknownAnchor>[] = [],
  ): UnknownAnchor[] {
    return this.anchors
      .filter((a) => !types.length || types.some((t) => a instanceof t))
      .filter((a) =>
        filters.every((c) => {
          if (a instanceof MatchingAnchor) {
            return a.getSchemaInstance().properties[c.key] === c.value;
          } else {
            return a.properties[c.key] === c.value;
          }
        }),
      )
      .map((a) => (a instanceof MatchingAnchor ? a.getActual() : a));
  }

  /**
   * To find anchors by their *schema* rather than by their class.
   *
   * This is how a module consumes what another module produced without importing its classes -
   * you match on the shape you need, and any anchor satisfying that shape is returned.
   * Anchors that do not satisfy the schema are skipped, not reported as errors.
   *
   * @param from The anchor schema to match against.
   * @param propertyFilters Each filter is a property `key` the anchor must carry with the given `value`.
   * @param options `searchBoundaryMembers` searches the whole boundary this model belongs to.
   * Set it to `false` to search only this model.
   *
   * @see Definition of [Anchors](/docs/fundamentals/anchors).
   */
  async getAnchorsMatchingSchema<S extends BaseAnchorSchema>(
    from: Constructable<S>,
    propertyFilters: ObjectKeyValue<S['properties']>[] = [],
    { searchBoundaryMembers = true }: { searchBoundaryMembers?: boolean } = {},
  ): Promise<MatchingAnchor<S>[]> {
    const matches: [AAnchor<S, any>, ((synth: any) => S) | undefined][] = [];
    const container = Container.getInstance();
    const schemaTranslationService = await container.get(SchemaTranslationService);

    const translatedSchema = schemaTranslationService.getTranslatedSchema<S, any>(from);
    if (translatedSchema) {
      from = translatedSchema.schema;
    }

    // An overlay holds the anchors it joins, so an anchor is taken once, from wherever it is found first.
    const boundaryMembers = searchBoundaryMembers ? (this.getBoundaryMembers() as UnknownModel[]) : [this];
    const anchors = [...new Set(boundaryMembers.map((m) => m.getAnchors()).flat())];
    while (anchors.length > 0) {
      const anchor = anchors.shift()!;

      try {
        const schemaInstance = getSchemaInstance(from, anchor.synth());
        const matchingSchemaInstance = (
          translatedSchema ? translatedSchema.translator(schemaInstance) : anchor.synth()
        ) as S;

        if (propertyFilters.every((f) => matchingSchemaInstance.properties[f.key as string] === f.value)) {
          matches.push([anchor as AAnchor<S, any>, translatedSchema ? translatedSchema.translator : undefined]);
        }
      } catch (error) {
        if (!(error instanceof SchemaError) && !(error instanceof ValidationTransactionError)) {
          throw error;
        }
      }
    }

    return matches.map((m) => new MatchingAnchor(m[0], m[1]));
  }

  /**
   * To find models by their schema. See {@link AModel.getAnchorsMatchingSchema}.
   *
   * @param schema The model schema to match against.
   * @param filters Each filter is a schema `key` the model must carry with the given `value`.
   * @param options `searchBoundaryMembers` searches the whole boundary this model belongs to.
   * Set it to `false` to search only this model.
   */
  async getModelsMatchingSchema<S extends object>(
    schema: Constructable<S>,
    filters: ObjectKeyValue<S>[] = [],
    { searchBoundaryMembers = true }: { searchBoundaryMembers?: boolean } = {},
  ): Promise<MatchingModel<S>[]> {
    const matches: [AModel<S, any>, ((synth: any) => S) | undefined][] = [];
    const container = Container.getInstance();
    const schemaTranslationService = await container.get(SchemaTranslationService);

    const translatedSchema = schemaTranslationService.getTranslatedSchema<S, any>(schema);
    if (translatedSchema) {
      schema = translatedSchema.schema;
    }

    const models = searchBoundaryMembers ? (this.getBoundaryMembers() as UnknownModel[]) : [this];
    while (models.length > 0) {
      const model = models.shift()!;

      try {
        const schemaInstance = getSchemaInstance(schema, model.synth() as object);
        const matchingSchemaInstance = (
          translatedSchema ? translatedSchema.translator(schemaInstance) : model.synth()
        ) as S;

        if (filters.every((f) => matchingSchemaInstance[f.key] === f.value)) {
          matches.push([model as AModel<S, any>, translatedSchema ? translatedSchema.translator : undefined]);
        }
      } catch (error) {
        if (!(error instanceof SchemaError) && !(error instanceof ValidationTransactionError)) {
          throw error;
        }
      }
    }

    return matches.map((m) => new MatchingModel(m[0], m[1]));
  }

  /**
   * To find overlays by their schema. See {@link AModel.getAnchorsMatchingSchema}.
   *
   * @param schema The overlay schema to match against.
   * @param propertyFilters Each filter is a property `key` the overlay must carry with the given `value`.
   * @param options `searchBoundaryMembers` searches the whole boundary this model belongs to.
   * Set it to `false` to search only this model.
   */
  async getOverlaysMatchingSchema<S extends BaseOverlaySchema>(
    schema: Constructable<S>,
    propertyFilters: ObjectKeyValue<S['properties']>[] = [],
    { searchBoundaryMembers = true }: { searchBoundaryMembers?: boolean } = {},
  ): Promise<MatchingModel<S>[]> {
    const matches: [AModel<S, any>, ((synth: any) => S) | undefined][] = [];
    const container = Container.getInstance();
    const schemaTranslationService = await container.get(SchemaTranslationService);

    const translatedSchema = schemaTranslationService.getTranslatedSchema<S, any>(schema);
    if (translatedSchema) {
      schema = translatedSchema.schema;
    }

    const overlays = searchBoundaryMembers
      ? (this.getBoundaryMembers() as UnknownModel[]).filter(
          (m) => (m.constructor as typeof AOverlay).NODE_TYPE === NodeType.OVERLAY,
        )
      : [this];
    while (overlays.length > 0) {
      const overlay = overlays.shift()!;

      try {
        const schemaInstance = getSchemaInstance(schema, overlay.synth() as object);
        const matchingSchemaInstance = (
          translatedSchema ? translatedSchema.translator(schemaInstance) : overlay.synth()
        ) as S;

        if (propertyFilters.every((f) => matchingSchemaInstance.properties[f.key as string] === f.value)) {
          matches.push([overlay as AModel<S, any>, translatedSchema ? translatedSchema.translator : undefined]);
        }
      } catch (error) {
        if (!(error instanceof SchemaError) && !(error instanceof ValidationTransactionError)) {
          throw error;
        }
      }
    }

    return matches.map((m) => new MatchingModel(m[0], m[1]));
  }

  /**
   * To find resources by their schema. See {@link AModel.getAnchorsMatchingSchema}.
   *
   * Only resources produced by the modules that own the searched models are considered, so this
   * returns another module's resources rather than every resource in the run.
   *
   * @param schema The resource schema to match against.
   * @param propertyFilters Each filter is a property `key` the resource must carry with the given `value`.
   * @param responseFilters Each filter is a response `key` the resource must carry with the given `value`.
   * @param options `searchBoundaryMembers` searches the whole boundary this model belongs to.
   * Set it to `false` to search only this model.
   */
  async getResourcesMatchingSchema<S extends BaseResourceSchema>(
    schema: Constructable<S>,
    propertyFilters: ObjectKeyValue<S['properties']>[] = [],
    responseFilters: ObjectKeyValue<S['response']>[] = [],
    { searchBoundaryMembers = true }: { searchBoundaryMembers?: boolean } = {},
  ): Promise<MatchingResource<S>[]> {
    const matches: [AResource<S, any>, ((synth: any) => S) | undefined][] = [];
    const container = Container.getInstance();
    const [inputService, schemaTranslationService] = await Promise.all([
      container.get(InputService),
      container.get(SchemaTranslationService),
    ]);

    const translatedSchema = schemaTranslationService.getTranslatedSchema<S, any>(schema);
    if (translatedSchema) {
      schema = translatedSchema.schema;
    }

    const models = searchBoundaryMembers ? (this.getBoundaryMembers() as UnknownModel[]) : [this];
    const searchedModuleIds = new Set<string>();
    while (models.length > 0) {
      const model = models.shift()!;

      // A module holding many nodes of the boundary is searched once.
      const moduleId =
        (model.constructor as typeof ANode).NODE_TYPE === NodeType.OVERLAY
          ? inputService.getModuleIdFromOverlay(model as UnknownOverlay)
          : inputService.getModuleIdFromModel(model);
      if (moduleId === undefined || searchedModuleIds.has(moduleId)) {
        continue;
      }
      searchedModuleIds.add(moduleId);
      const moduleResources = inputService.getModuleResources(moduleId);
      for (const r of moduleResources) {
        try {
          const schemaInstance = getSchemaInstance(schema, r.synth());
          const matchingSchemaInstance = (
            translatedSchema ? translatedSchema.translator(schemaInstance) : r.synth()
          ) as S;

          if (
            propertyFilters.every((f) => matchingSchemaInstance.properties[f.key as string] === f.value) &&
            responseFilters.every((f) => matchingSchemaInstance.response[f.key as string] === f.value)
          ) {
            matches.push([r, translatedSchema ? translatedSchema.translator : undefined]);
          }
        } catch (error) {
          if (!(error instanceof SchemaError) && !(error instanceof ValidationTransactionError)) {
            throw error;
          }
        }
      }
    }

    return matches.map((m) => new MatchingResource(m[0], m[1]));
  }

  /**
   * To detach every anchor from this model.
   */
  removeAllAnchors(): void {
    const anchors = this.getAnchors();
    while (anchors.length > 0) {
      this.removeAnchor(anchors.shift()!);
    }
  }

  /**
   * To detach an anchor from this model. Detaching an anchor that is not attached is a no-op.
   */
  removeAnchor(anchor: MatchingAnchor<BaseAnchorSchema> | UnknownAnchor): void {
    const existingAnchorIndex =
      anchor instanceof MatchingAnchor
        ? this.getAnchorIndex(anchor.getActual().anchorId, anchor.getActual().getParent())
        : this.getAnchorIndex(anchor.anchorId, anchor.getParent());
    if (existingAnchorIndex !== -1) {
      this.anchors.splice(existingAnchorIndex, 1);
    }
  }

  /**
   * Returns the node's context, the string that names it uniquely in the graph: its own key, then its
   * parent's context, e.g. `region=aws-eu-west-1a,account=123456789012,app=shop`. Octo calls it once and
   * keeps the result.
   */
  abstract override setContext(): string | undefined;

  /**
   * Returns the node's schema: the value of every field its schema declares, as it is now. Octo writes
   * it into state and matches it against the schemas modules ask for.
   */
  abstract override synth(): S;
}
