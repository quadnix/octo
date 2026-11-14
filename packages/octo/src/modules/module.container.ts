import type {
  Constructable,
  ModelSerializedOutput,
  ModuleSchemaInputs,
  UnknownModel,
  UnknownModule,
} from '../app.type.js';
import { Factory } from '../decorators/factory.decorator.js';
import { InputRegistrationError, ModuleError } from '../errors/index.js';
import { ModuleEvent } from '../events/index.js';
import { Container } from '../functions/container/container.js';
import { CommitHook } from '../functions/hook/commit.hook.js';
import { ModelActionHook } from '../functions/hook/model-action.hook.js';
import { ResourceActionHook } from '../functions/hook/resource-action.hook.js';
import type { ANode } from '../functions/node/node.abstract.js';
import { getSchemaInstance, getSchemaKeys } from '../functions/schema/schema.js';
import { OverlayDataRepository } from '../overlays/overlay-data.repository.js';
import { AOverlay } from '../overlays/overlay.abstract.js';
import { EventService } from '../services/event/event.service.js';
import { InputService } from '../services/input/input.service.js';
import { DiffUtility } from '../utilities/diff/diff.utility.js';
import { ObjectUtility } from '../utilities/object/object.utility.js';
import type { AModule } from './module.abstract.js';

type ModuleOptions = {
  packageName: string;
};

/**
 * @internal
 */
export class ModuleContainer {
  private modules: {
    hidden: boolean;
    instances: {
      applied: boolean;
      inputKeys: string[];
      inputs: { [key: string]: unknown };
      intent?: string;
      moduleId: string;
    }[];
    module: Constructable<UnknownModule>;
    properties: ModuleOptions;
  }[] = [];

  /**
   * @internal
   */
  constructor(
    private readonly eventService: EventService,
    private readonly inputService: InputService,
    private readonly overlayDataRepository: OverlayDataRepository,
  ) {}

  /**
   * @internal
   */
  async apply(): Promise<{ [key: string]: unknown }> {
    const result = {};

    for (const moduleMetadata of this.modules) {
      if (moduleMetadata.hidden) {
        const { module } = moduleMetadata;

        // Create new module instance.
        const instance = new module('');
        // Register module hooks.
        this.registerHooks(instance.registerHooks());

        continue;
      }

      const { instances, module } = moduleMetadata;
      for (const i of instances) {
        if (i.applied) {
          continue;
        }

        // Given a list of keys to the module, resolve the inputs with actual values.
        const resolvedModuleInputs = i.inputKeys.reduce((accumulator, current) => {
          accumulator[current] = this.inputService.resolve(`${i.moduleId}.input.${current}`);
          return accumulator;
        }, {});

        // Create an instance of module schema based on the resolved input values.
        // An error will be thrown if the resolved input does not match the module schema.
        const resolvedModuleSchema = getSchemaInstance(
          (module as unknown as typeof AModule).MODULE_SCHEMA,
          resolvedModuleInputs,
        );

        // Re-register module inputs. This now includes all the optional properties that were not provided in inputs.
        for (const [key, value] of Object.entries(resolvedModuleSchema)) {
          try {
            this.inputService.registerInput(i.moduleId, key, value);
          } catch (error) {
            if (!(error instanceof InputRegistrationError)) {
              throw error;
            }
          }
        }

        // Create new module instance.
        const instance = new module(i.moduleId);
        // Register module hooks.
        this.registerHooks(instance.registerHooks());
        // Register module metadata.
        const metadata = await instance.registerMetadata(resolvedModuleSchema);
        for (const [key, value] of Object.entries(metadata)) {
          this.inputService.registerMetadata(i.moduleId, key, value);
        }

        // Run module. Register module output, and return the module output.
        let models = (await instance.onInit(resolvedModuleSchema)) as UnknownModel | UnknownModel[];
        if (!Array.isArray(models)) {
          models = [models];
        }

        // Register module outputs.
        for (const model of models) {
          if (model instanceof AOverlay) {
            this.overlayDataRepository.add(model);
            this.inputService.registerOverlay(i.moduleId, model);
            result[`${i.moduleId}.overlay.${model.overlayId}`] = model;
          } else {
            this.inputService.registerModel(i.moduleId, model);
            result[`${i.moduleId}.model.${(model.constructor as typeof ANode).NODE_NAME}`] = model;
          }
        }
        // Register module.
        this.inputService.registerModule(i.moduleId, instance);

        i.applied = true;
        this.eventService.emit(
          new ModuleEvent(module.name, { inputs: { ...resolvedModuleSchema }, moduleId: i.moduleId }),
        );
      }
    }

    return result;
  }

  /**
   * @internal
   */
  getMetadata(module: Constructable<UnknownModule> | string): ModuleContainer['modules'][0] | undefined {
    const index = this.getMetadataIndex(module);
    return index === -1 ? undefined : this.modules[index];
  }

  /**
   * @internal
   */
  getMetadataIndex(module: Constructable<UnknownModule> | string): number {
    const moduleName =
      typeof module === 'string' ? module : `${(module as unknown as typeof AModule).MODULE_PACKAGE}/${module.name}`;
    return this.modules.findIndex((m) => `${m.properties.packageName}/${m.module.name}` === moduleName);
  }

  /**
   * @internal
   */
  getModuleInstanceInputKeys(moduleId: string): string[] {
    const moduleIndex = this.modules.findIndex((m) => m.instances.findIndex((i) => i.moduleId === moduleId) !== -1);
    if (moduleIndex === -1) {
      throw new ModuleError(`Module "${moduleId}" not yet loaded!`, moduleId);
    }
    return this.modules[moduleIndex].instances.find((i) => i.moduleId === moduleId)!.inputKeys;
  }

  /**
   * Every module that ran, by module id, with the inputs it was given before references resolved, and its intent.
   *
   * @internal
   */
  getModuleInstances(): ModelSerializedOutput['modules'] {
    const modules: ModelSerializedOutput['modules'] = {};
    for (const { instances, module, properties } of this.modules) {
      for (const { applied, inputs, intent, moduleId } of instances) {
        if (applied) {
          modules[moduleId] = {
            className: `${properties.packageName}/${module.name}`,
            inputs,
            ...(intent ? { intent } : {}),
          };
        }
      }
    }
    return modules;
  }

  /**
   * Whether any module was loaded.
   *
   * @internal
   */
  hasLoadedModules(): boolean {
    return this.modules.some((m) => m.instances.length > 0);
  }

  /**
   * @internal
   */
  load<M extends UnknownModule>(
    module: Constructable<M> | string,
    moduleId: string,
    inputs: ModuleSchemaInputs<M>,
    intent?: string,
  ): void {
    const moduleName =
      typeof module === 'string' ? module : `${(module as unknown as typeof AModule).MODULE_PACKAGE}/${module.name}`;
    const m = this.getMetadata(module);
    if (!m) {
      throw new ModuleError(`Module "${moduleName}" not yet registered!`, moduleName);
    }

    // Octo reads a reference such as `${{module-id.model.region}}` by splitting it on dots.
    if (moduleId.includes('.')) {
      throw new ModuleError(`Module id "${moduleId}" cannot contain "."!`, moduleName);
    }

    // An input the module does not declare would otherwise read as unset.
    const inputKeys = getSchemaKeys((m.module as unknown as typeof AModule).MODULE_SCHEMA);
    const unknownInputKey = Object.keys(inputs).find((key) => !inputKeys.includes(key));
    if (unknownInputKey) {
      throw new ModuleError(`Module "${moduleId}" has no input "${unknownInputKey}"!`, moduleName);
    }

    // Loading a module again under its id, with the same inputs, changes nothing. Any other module
    // under that id would be lost.
    const copiedInputs = ObjectUtility.deepCopy(inputs);
    const existing = this.modules.find((metadata) => metadata.instances.some((i) => i.moduleId === moduleId));
    if (existing) {
      const instance = existing.instances.find((i) => i.moduleId === moduleId)!;
      if (existing === m && DiffUtility.isObjectDeepEquals(instance.inputs, copiedInputs)) {
        m.hidden = false;
        return;
      }
      throw new ModuleError(`Module id "${moduleId}" is already in use!`, moduleName);
    }

    m.hidden = false;

    m.instances.push({
      applied: false,
      inputKeys,
      inputs: copiedInputs,
      intent,
      moduleId,
    });
    // A copy of its own: resolving an input overwrites it in place, which would change the copy kept
    // above to compare a later load against.
    for (const [key, value] of Object.entries(copiedInputs)) {
      this.inputService.registerInput(moduleId, key, ObjectUtility.deepCopy(value));
    }
  }

  /**
   * @internal
   */
  order(modules: (Constructable<UnknownModule> | string)[]): void {
    this.modules.sort((a, b) => {
      const aIndex = modules.findIndex((m) => {
        const moduleName = typeof m === 'string' ? m : `${(m as unknown as typeof AModule).MODULE_PACKAGE}/${m.name}`;
        return `${a.properties.packageName}/${a.module.name}` === moduleName;
      });
      const bIndex = modules.findIndex((m) => {
        const moduleName = typeof m === 'string' ? m : `${(m as unknown as typeof AModule).MODULE_PACKAGE}/${m.name}`;
        return `${b.properties.packageName}/${b.module.name}` === moduleName;
      });
      return aIndex - bIndex;
    });
  }

  /**
   * @internal
   */
  register(module: Constructable<UnknownModule>, properties: ModuleOptions): void {
    const moduleName = `${(module as unknown as typeof AModule).MODULE_PACKAGE}/${module.name}`;
    if (!this.modules.some((m) => `${m.properties.packageName}/${m.module.name}` === moduleName)) {
      this.modules.push({ hidden: true, instances: [], module, properties });
    }
  }

  /**
   * @internal
   */
  registerHooks({
    postCommitHooks,
    postModelActionHooks,
    postResourceActionHooks,
    preCommitHooks,
    preModelActionHooks,
    preResourceActionHooks,
  }: {
    postCommitHooks?: Parameters<CommitHook['collectHooks']>[0]['postHooks'];
    postModelActionHooks?: Parameters<ModelActionHook['collectHooks']>[0]['postHooks'];
    postResourceActionHooks?: Parameters<ResourceActionHook['collectHooks']>[0]['postHooks'];
    preCommitHooks?: Parameters<CommitHook['collectHooks']>[0]['preHooks'];
    preModelActionHooks?: Parameters<ModelActionHook['collectHooks']>[0]['preHooks'];
    preResourceActionHooks?: Parameters<ResourceActionHook['collectHooks']>[0]['preHooks'];
  } = {}): void {
    CommitHook.getInstance().collectHooks({ postHooks: postCommitHooks, preHooks: preCommitHooks });
    ModelActionHook.getInstance().collectHooks({
      postHooks: postModelActionHooks,
      preHooks: preModelActionHooks,
    });
    ResourceActionHook.getInstance().collectHooks({
      postHooks: postResourceActionHooks,
      preHooks: preResourceActionHooks,
    });
  }

  /**
   * @internal
   */
  reset(): void {
    for (const m of this.modules) {
      m.hidden = true;
      m.instances = [];
    }
  }

  /**
   * @internal
   */
  unload(module: Constructable<UnknownModule>): void {
    const m = this.getMetadata(module);
    if (m) {
      m.hidden = true;
    }
  }
}

/**
 * @internal
 */
@Factory<ModuleContainer>(ModuleContainer)
export class ModuleContainerFactory {
  private static instance: ModuleContainer;

  /**
   * @internal
   */
  static async create(forceNew: boolean = false): Promise<ModuleContainer> {
    const [eventService, inputService, overlayDataRepository] = await Promise.all([
      Container.getInstance().get(EventService),
      Container.getInstance().get(InputService),
      Container.getInstance().get(OverlayDataRepository),
    ]);

    if (!this.instance) {
      this.instance = new ModuleContainer(eventService, inputService, overlayDataRepository);
    }

    if (forceNew) {
      this.instance.reset();
    }

    return this.instance;
  }
}
