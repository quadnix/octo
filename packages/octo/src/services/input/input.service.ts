import type { UnknownModel, UnknownModule, UnknownNode, UnknownOverlay, UnknownResource } from '../../app.type.js';
import { Factory } from '../../decorators/factory.decorator.js';
import { InputRegistrationError, InputResolutionError } from '../../errors/index.js';
import { Container } from '../../functions/container/container.js';
import type { ANode } from '../../functions/node/node.abstract.js';
import type { Account } from '../../models/account/account.model.js';
import { OverlayDataRepository } from '../../overlays/overlay-data.repository.js';
import { ResourceDataRepository } from '../../resources/resource-data.repository.js';
import { ObjectUtility } from '../../utilities/object/object.utility.js';
import { ImportService } from '../import/import.service.js';

/**
 * @internal
 */
export class InputService {
  private inputs: { [key: string]: unknown } = {};

  private metadata: { [key: string]: unknown } = {};

  private models: { [key: string]: UnknownModel } = {};

  private modules: { [key: string]: UnknownModule } = {};

  private overlays: { [key: string]: string } = {};

  private resourceCreators: { [key: string]: string } = {}; // Resource context -> creating node context.

  private resourceModels: { [key: string]: Set<string> } = {}; // Resource context -> producing node contexts.

  private resources: { [key: string]: string } = {};

  private tags: { [key: string]: { [key: string]: string | { [key: string]: string } } } = {
    _global: {},
  };

  /**
   * @internal
   */
  constructor(
    private readonly importService: ImportService,
    private readonly overlayDataRepository: OverlayDataRepository,
    private readonly resourceDataRepository: ResourceDataRepository,
  ) {}

  /**
   * @internal
   */
  getAllNodeKeys(moduleId: string): string[] {
    const keys: string[] = [];

    for (const key of Object.keys(this.models)) {
      if (key.startsWith(`${moduleId}.model`)) {
        keys.push(key);
      }
    }

    for (const key of Object.keys(this.overlays)) {
      if (key.startsWith(`${moduleId}.overlay`)) {
        keys.push(key);
      }
    }

    for (const key of Object.keys(this.resources)) {
      if (key.startsWith(`${moduleId}.resource`)) {
        keys.push(key);
      }
    }

    return keys;
  }

  /**
   * @internal
   */
  getCreatorFromResource(resource: UnknownResource): string | undefined {
    return this.resourceCreators[resource.getContext()];
  }

  /**
   * @internal
   */
  getMetadataKeys(moduleId: string): string[] {
    return Object.keys(this.metadata).filter((key) => key.startsWith(`${moduleId}.metadata`));
  }

  /**
   * Every model registered, each once.
   *
   * @internal
   */
  getModels(): UnknownModel[] {
    return [...new Set(Object.values(this.models))];
  }

  /**
   * @internal
   */
  getModelsFromResource(resource: UnknownResource): string[] {
    return [...(this.resourceModels[resource.getContext()] ?? [])].sort();
  }

  /**
   * @internal
   */
  getModule<M extends UnknownModule>(moduleId: string): M | undefined {
    const moduleKey = `${moduleId}.module`;
    return this.modules[moduleKey] as M | undefined;
  }

  /**
   * @internal
   */
  getModuleIdFromModel(model: UnknownModel): string | undefined {
    const context = model.getContext();
    const entry = Object.entries(this.models).find(([, m]) => m.getContext() === context);
    return entry?.[0].split('.')[0];
  }

  /**
   * @internal
   */
  getModuleIdFromOverlay(overlay: UnknownOverlay): string | undefined {
    const context = overlay.getContext();
    const entry = Object.entries(this.overlays).find(([, o]) => o === context);
    return entry?.[0].split('.')[0];
  }

  /**
   * @internal
   */
  getModuleIdFromResource(resource: UnknownResource): string | undefined {
    const context = resource.getContext();
    const entry = Object.entries(this.resources).find(([, r]) => r === context);
    return entry?.[0].split('.')[0];
  }

  /**
   * Every module id a module, model, overlay or resource was registered under.
   *
   * @internal
   */
  getModuleIds(): string[] {
    const keys = [
      ...Object.keys(this.models),
      ...Object.keys(this.modules),
      ...Object.keys(this.overlays),
      ...Object.keys(this.resources),
    ];
    return [...new Set(keys.map((key) => key.split('.')[0]))];
  }

  /**
   * The models a module registered, each once.
   *
   * @internal
   */
  getModuleModels(moduleId: string): UnknownModel[] {
    const models = Object.entries(this.models)
      .filter(([key]) => key.startsWith(`${moduleId}.model.`))
      .map(([, model]) => model);
    return [...new Set(models)];
  }

  /**
   * The overlays a module registered.
   *
   * @internal
   */
  getModuleOverlays(moduleId: string): UnknownOverlay[] {
    return Object.entries(this.overlays)
      .filter(([key]) => key.startsWith(`${moduleId}.overlay.`))
      .map(([, context]) => this.overlayDataRepository.getByContext(context)!);
  }

  /**
   * The resources a module's actions created. A resource belongs to its creator: only that module's
   * actions find it here and only its tags apply, though another module may change it through the
   * resource's own methods.
   *
   * @internal
   */
  getModuleResources(moduleId: string): UnknownResource[] {
    const resourceKeys: string[] = [];

    for (const key of Object.keys(this.resources)) {
      if (key.startsWith(`${moduleId}.resource`)) {
        resourceKeys.push(this.resources[key]);
      }
    }

    return resourceKeys.map((r) => this.resourceDataRepository.getNewResourceByContext(r)!);
  }

  /**
   * Returns the root model of the graph - the one and only `App` registered by any module. A store's
   * app is never the root.
   */
  getRootModel(): UnknownModel {
    const apps = Object.entries(this.models).filter(
      ([, model]) => (model.constructor as typeof ANode).NODE_NAME === 'app',
    );
    const storeApps = apps.filter(([key]) => this.importService.isStoreModule(key.split('.')[0]));
    const matches = apps.filter((app) => !storeApps.includes(app));

    const distinct: [string, UnknownModel][] = [];
    for (const match of matches) {
      if (!distinct.some(([, model]) => model === match[1])) {
        distinct.push(match);
      }
    }

    if (distinct.length === 0) {
      throw new InputResolutionError('No app model is registered!', 'model.app');
    }
    if (distinct.length > 1) {
      throw new InputResolutionError(
        `Multiple app models are registered: ${distinct.map(([key]) => key).join(', ')}!`,
        'model.app',
      );
    }
    return distinct[0][1];
  }

  /**
   * Registers the inputs passed to an instance of module.
   * It maps the input key provided to the module with the input value.
   * The value can be a direct value, or can be a reference "${{var}}" to
   * another input, module, overlay, or resource.
   */
  registerInput(moduleId: string, key: string, value: unknown): void {
    const inputKey = `${moduleId}.input.${key}`;
    if (Object.prototype.hasOwnProperty.call(this.inputs, inputKey)) {
      throw new InputRegistrationError('Input has already been registered!', inputKey);
    }
    this.inputs[inputKey] = value;
  }

  /**
   * @internal
   */
  registerMetadata(moduleId: string, key: string, value: unknown): void {
    const metadataKey = `${moduleId}.metadata.${key}`;
    if (Object.prototype.hasOwnProperty.call(this.metadata, metadataKey)) {
      throw new InputRegistrationError('Metadata has already been registered!', metadataKey);
    }
    this.metadata[metadataKey] = value;
  }

  /**
   * Registers the model generated by an instance of module.
   * The key is a reference to the model generated by the module, and maps directly to the model instance.
   */
  registerModel(moduleId: string, model: UnknownModel): void {
    const modelKey = `${moduleId}.model.${(model.constructor as typeof ANode).NODE_NAME}`;
    if (Object.prototype.hasOwnProperty.call(this.models, modelKey)) {
      throw new InputRegistrationError('Model has already been registered!', modelKey);
    }

    // Two nodes of one context would be one node to every lookup, such as an app named after a store's.
    const context = model.getContext();
    const [existingKey] = Object.entries(this.models).find(([, m]) => m !== model && m.getContext() === context) ?? [];
    if (existingKey !== undefined) {
      throw new InputRegistrationError(
        `Model "${context}" of module "${moduleId}" is already declared by module "${existingKey.split('.')[0]}"!`,
        modelKey,
      );
    }

    this.models[modelKey] = model;

    // Whatever builds a client for an account reads its credentials off the model, whether the app
    // declared the account or read it from another app's state.
    if ((model.constructor as typeof ANode).NODE_NAME === 'account') {
      const { accountId } = model as Account;
      Container.getInstance().replaceValue('Account', model, { metadata: { accountId } });
    }
  }

  /**
   * @internal
   */
  registerModule(moduleId: string, module: UnknownModule): void {
    const moduleKey = `${moduleId}.module`;
    if (Object.prototype.hasOwnProperty.call(this.modules, moduleKey)) {
      throw new InputRegistrationError('Module has already been registered!', moduleKey);
    }
    this.modules[moduleKey] = module;
  }

  /**
   * Registers the overlay generated by an instance of module.
   * The key is a reference to the overlay generated by the module, and maps to the overlay context.
   */
  registerOverlay(moduleId: string, overlay: UnknownOverlay): void {
    const overlayKey = `${moduleId}.overlay.${overlay.overlayId}`;
    if (Object.prototype.hasOwnProperty.call(this.overlays, overlayKey)) {
      throw new InputRegistrationError('Overlay has already been registered!', overlayKey);
    }
    this.overlays[overlayKey] = overlay.getContext();
  }

  /**
   * Registers the resource generated by an instance of module.
   * The key is a reference to the resource generated by the module, by its `localResourceId`, and maps
   * to the resource context. A module's resources must have distinct `localResourceId`s, even in
   * different scopes, since the module's actions find them by it. The `node` is the model or overlay
   * whose action created the resource; a resource made outside an action has none.
   */
  registerResource(moduleId: string, resource: UnknownResource, node?: UnknownModel | UnknownOverlay): void {
    const resourceKey = `${moduleId}.resource.${resource.localResourceId}`;
    if (Object.prototype.hasOwnProperty.call(this.resources, resourceKey)) {
      throw new InputRegistrationError(
        `Module "${moduleId}" creates two resources named "${resource.localResourceId}"!`,
        resourceKey,
      );
    }
    this.resources[resourceKey] = resource.getContext();
    if (node) {
      this.resourceCreators[resource.getContext()] = node.getContext();
    }
  }

  /**
   * Records that the action of a model or overlay produced a resource, which may already have been
   * produced by another.
   */
  registerResourceModel(resource: UnknownResource, node: UnknownModel | UnknownOverlay): void {
    const context = resource.getContext();
    this.resourceModels[context] ??= new Set();
    this.resourceModels[context].add(node.getContext());
  }

  /**
   * @internal
   */
  registerTag(
    scope: true | { moduleId: string } | { moduleId: string; resourceContext: string },
    tags: { [key: string]: string },
  ): void {
    const hasResourceContext = (
      scope: Parameters<typeof InputService.prototype.registerTag>[0],
    ): scope is { moduleId: string; resourceContext: string } => {
      return Object.prototype.hasOwnProperty.call(scope, 'resourceContext');
    };

    const moduleId = scope === true ? '_global' : scope.moduleId;
    if (!moduleId) {
      throw new InputRegistrationError('Module not found!', 'undefined');
    }
    if (moduleId !== '_global' && !this.getModule(moduleId)) {
      throw new InputRegistrationError('Module not found!', moduleId);
    }
    if (hasResourceContext(scope)) {
      const moduleResourceContexts = this.getModuleResources(moduleId).map((r) => r.getContext());
      if (!moduleResourceContexts.includes(scope.resourceContext)) {
        throw new InputRegistrationError('Resource not found!', scope.resourceContext);
      }
    }

    if (!Object.prototype.hasOwnProperty.call(this.tags, moduleId)) {
      this.tags[moduleId] = {};
    }

    let scopedTagContainer = this.tags[moduleId];
    if (hasResourceContext(scope)) {
      if (!Object.prototype.hasOwnProperty.call(scopedTagContainer, scope.resourceContext)) {
        scopedTagContainer[scope.resourceContext] = {};
      }
      scopedTagContainer = scopedTagContainer[scope.resourceContext] as { [key: string]: string };
    }

    for (const [key, value] of Object.entries(tags)) {
      if (Object.prototype.hasOwnProperty.call(scopedTagContainer, key)) {
        throw new InputRegistrationError('Tag has already been registered!', key);
      }
      scopedTagContainer[key] = value;
    }
  }

  /**
   * @internal
   */
  resolve(key: string): unknown | undefined {
    const originalKey = key;
    if (!['metadata', 'tag'].includes(key.split('.')[1])) {
      key = this.resolveInputKey(key);
    }
    const keyParts = key.split('.');

    // An input pointing to a node no module has created yet.
    if (
      originalKey.split('.')[1] === 'input' &&
      key !== originalKey &&
      ['model', 'overlay', 'resource'].includes(keyParts[1]) &&
      !this.hasNode(key)
    ) {
      this.refuseMissingReference(`\${{${key}}}`, originalKey);
    }

    switch (keyParts[1]) {
      case 'input': {
        const input = this.inputs[key];
        if (typeof input === 'object' && input !== null) {
          ObjectUtility.onEveryNestedKey(input, (parent, currentKey, currentValue) => {
            const reference =
              typeof currentValue === 'string' ? currentValue.match(/^\$\{\{(.+)}}$/)?.[1].trim() : undefined;
            if (
              reference &&
              ['model', 'overlay', 'resource'].includes(reference.split('.')[1]) &&
              !this.hasNode(reference)
            ) {
              this.refuseMissingReference(currentValue as string, key);
            }
            parent[currentKey] = this.resolveInputValue(currentValue);
          });
        }
        return input;
      }
      case 'metadata': {
        return this.metadata[key];
      }
      case 'model': {
        const model = this.models[keyParts.slice(0, 3).join('.')];
        if (!model) {
          return undefined;
        }
        this.refuseUnloadedNode(model, key);
        return this.resolveObjectPath(model, keyParts.slice(3).join('.'));
      }
      case 'overlay': {
        const overlayContext = this.overlays[keyParts.slice(0, 3).join('.')];
        const overlay = this.overlayDataRepository.getByContext(overlayContext);
        if (!overlay) {
          return undefined;
        }
        this.refuseUnloadedNode(overlay, key);
        return this.resolveObjectPath(overlay, keyParts.slice(3).join('.'));
      }
      case 'resource': {
        const resourceContext = this.resources[keyParts.slice(0, 3).join('.')];
        const resource = this.resourceDataRepository.getNewResourceByContext(resourceContext);
        if (!resource) {
          return undefined;
        }
        return this.resolveObjectPath(resource, keyParts.slice(3).join('.'));
      }
      case 'tag': {
        const moduleId = keyParts[0];
        const resourceContext = keyParts[2];
        const moduleTags = Object.keys(this.tags[moduleId] || {})
          .filter((t) => typeof this.tags[moduleId][t] === 'string')
          .reduce<{ [key: string]: string }>((accumulator, current) => {
            accumulator[current] = this.tags[moduleId][current] as string;
            return accumulator;
          }, {});
        const resourceTags =
          resourceContext && typeof this.tags[moduleId]?.[resourceContext] === 'object'
            ? this.tags[moduleId][resourceContext]
            : {};
        const resourceOverriddenTags = {
          ...(this.tags['_global'] || {}),
          ...moduleTags,
          ...resourceTags,
        };
        ObjectUtility.onEveryNestedKey(resourceOverriddenTags, (parent, currentKey, currentValue) => {
          parent[currentKey] = this.resolveInputValue(currentValue);
        });
        for (const [key, value] of Object.entries(resourceOverriddenTags)) {
          if (value === undefined) {
            throw new InputResolutionError('Tag value is undefined!', key);
          } else if (typeof (value as unknown) !== 'string') {
            throw new InputResolutionError('Tag value is not a string!', key);
          }
        }
        return resourceOverriddenTags;
      }
      default:
        return undefined;
    }
  }

  /**
   * Whether the model, overlay or resource a key such as `module.model.region` names exists.
   */
  private hasNode(key: string): boolean {
    const [, kind] = key.split('.');
    const nodeKey = key.split('.').slice(0, 3).join('.');
    if (kind === 'model') {
      return nodeKey in this.models;
    }
    if (kind === 'overlay') {
      return nodeKey in this.overlays;
    }
    return nodeKey in this.resources;
  }

  /**
   * Refuses an input pointing to what does not exist. A module's models, overlays and resources exist
   * once it has run, and modules run in the order of their types, so the usual cause is a module
   * whose type is ordered after the type of the module referring to it.
   */
  private refuseMissingReference(reference: string, inputKey: string): never {
    throw new InputResolutionError(`Input "${inputKey}" refers to "${reference}", which does not exist!`, inputKey);
  }

  /**
   * Refuses a stand-in for a class this app does not import, since a module cannot use one.
   */
  private refuseUnloadedNode(node: UnknownNode, key: string): void {
    const className = (node.constructor as { UNLOADED_CLASS_NAME?: string }).UNLOADED_CLASS_NAME;
    if (className !== undefined) {
      throw new InputResolutionError(`"${key}" is a "${className}", which this app does not import!`, key);
    }
  }

  /**
   * Given an input key, returns the resolved input key.
   * An input key is resolved when the value is not a pointer to another input.
   * Otherwise, an input key could be referencing another input, module, overlay, or resource.
   * E.g. module.input.key = ${{another_module.input.key}}
   * This method traverses the value of the input key recursively until it is resolved.
   */
  private resolveInputKey(inputKey: string, maxRecursion = 15, originalInputKey?: string): string {
    if (maxRecursion === 0) {
      throw new InputResolutionError('Input could not be resolved!', originalInputKey || inputKey);
    }

    const value = this.inputs[inputKey];

    // If an input key is not found, or is not a string, it is either undefined, or is a non-input value.
    // In this case, the value is resolved and the current input key is returned.
    if (!value || typeof value !== 'string') {
      return inputKey;
    }

    // An input key without the ${{var}} pattern is already resolved.
    const pattern = value.match(/^\$\{\{(.+)}}$/);
    if (!pattern) {
      return inputKey;
    }

    return this.resolveInputKey(pattern[1].trim(), maxRecursion - 1, originalInputKey || inputKey);
  }

  /**
   * @internal
   */
  private resolveInputValue(inputValue: unknown, maxRecursion = 15, originalInputValue?: unknown): unknown {
    if (maxRecursion === 0) {
      throw new InputResolutionError('Input could not be resolved!', (originalInputValue || inputValue) as string);
    }

    // If an input value is not found, or is not a string, it is either undefined, or is a non-input value.
    // In this case, the value is resolved and that current input value is returned.
    if (!inputValue || typeof inputValue !== 'string') {
      return inputValue;
    }

    // An input value without the ${{var}} pattern is already resolved.
    const pattern = inputValue.match(/^\$\{\{(.+)}}$/);
    if (!pattern) {
      return inputValue;
    }

    return this.resolveInputValue(this.resolve(pattern[1].trim()), maxRecursion - 1, originalInputValue || inputValue);
  }

  // Source: https://stackoverflow.com/a/69459511/1834562
  /**
   * @internal
   */
  private resolveObjectPath(subject: object, path: string): any {
    if (!path.length) {
      return subject;
    }

    return path.split('.').reduce((obj, key) => obj?.[key], subject);
  }
}

/**
 * @internal
 */
@Factory<InputService>(InputService)
export class InputServiceFactory {
  private static instance: InputService;

  /**
   * @internal
   */
  static async create(forceNew: boolean = false): Promise<InputService> {
    const importService = await Container.getInstance().get(ImportService);
    const overlayDataRepository = await Container.getInstance().get(OverlayDataRepository);
    const resourceDataRepository = await Container.getInstance().get(ResourceDataRepository);

    if (!this.instance) {
      this.instance = new InputService(importService, overlayDataRepository, resourceDataRepository);
    }

    if (forceNew) {
      this.instance['inputs'] = {};
      this.instance['metadata'] = {};
      this.instance['models'] = {};
      this.instance['modules'] = {};
      this.instance['overlays'] = {};
      this.instance['resourceCreators'] = {};
      this.instance['resourceModels'] = {};
      this.instance['resources'] = {};
      this.instance['tags'] = {
        _global: {},
      };
    }

    return this.instance;
  }
}
