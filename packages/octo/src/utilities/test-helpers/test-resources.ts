import { type Constructable, type IUnknownResourceAction, NodeType, type UnknownResource } from '../../app.type.js';
import { Container } from '../../functions/container/container.js';
import { ResourceDataRepository } from '../../resources/resource-data.repository.js';
import { AResource } from '../../resources/resource.abstract.js';
import type { BaseResourceSchema } from '../../resources/resource.schema.js';
import { ATerraformResource } from '../../resources/terraform-resource.abstract.js';
import { InputService } from '../../services/input/input.service.js';
import { ResourceSerializationService } from '../../services/serialization/resource/resource-serialization.service.js';
import type { TerraformModuleScope } from '../../services/terraform/terraform.service.js';
import { TransactionService } from '../../services/transaction/transaction.service.js';
import { NodeUtility } from '../node/node.utility.js';
import { TEST_MODULE_ID } from './test-modules.js';
/**
 * Creates and commits test resources for `TestModuleContainer`.
 *
 * @internal
 */
export class TestResources {
  /**
   * @internal
   */
  static async commitResources({
    skipAddActualResource = false,
  }: {
    skipAddActualResource?: boolean;
  } = {}): Promise<void> {
    const container = Container.getInstance();
    const [resourceDataRepository, resourceSerializationService] = await Promise.all([
      container.get(ResourceDataRepository),
      container.get(ResourceSerializationService),
    ]);

    if (!skipAddActualResource) {
      const deReferenceResource = async (context: string): Promise<UnknownResource> => {
        return resourceDataRepository.getActualResourceByContext(context)!;
      };

      const sortedNewResources = NodeUtility.sortResourcesByDependency(
        resourceDataRepository.getNewResourcesByProperties(),
      );
      for (const resource of sortedNewResources) {
        const resourceClone = await AResource.cloneResource(resource, deReferenceResource);
        resourceDataRepository.addActualResource(resourceClone);
      }
    }

    const actualSerializedResources = await resourceSerializationService.serializeActualResources();
    const oldSerializedResources = await resourceSerializationService.serializeNewResources();
    await resourceSerializationService.deserialize(actualSerializedResources, oldSerializedResources);
  }

  /**
   * @internal
   */
  static createResource(
    nodeName: string,
  ): Constructable<AResource<any, any>> & { setClassName(className: string): Constructable<AResource<any, any>> } {
    return class extends AResource<BaseResourceSchema, any> {
      static override readonly NODE_NAME: string = nodeName;
      static override readonly NODE_PACKAGE: string = '@octo';
      static override readonly NODE_SCHEMA = {};
      static override readonly NODE_TYPE: NodeType = NodeType.RESOURCE;

      /**
       * @internal
       */
      constructor(
        resourceId: string,
        properties: BaseResourceSchema['properties'] = {},
        parents: UnknownResource[] = [],
      ) {
        AResource.withIdentity(resourceId);
        super(properties, parents);
      }

      /**
       * @internal
       */
      static setClassName(className: string): Constructable<AResource<any, any>> {
        Object.defineProperty(this, 'name', { value: className });
        return this;
      }

      /**
       * @internal
       */
      protected static override instantiate(cls: any, resource: BaseResourceSchema, parents: UnknownResource[]): any {
        return new cls(resource.resourceId, resource.properties, parents);
      }
    };
  }

  /**
   * @internal
   */
  static async createResources(
    args: UnknownResource[],
    { moduleId = TEST_MODULE_ID, save = false }: { moduleId?: string; save?: boolean } = {},
  ): Promise<{ [key: string]: UnknownResource }> {
    const container = Container.getInstance();
    const [inputService, resourceDataRepository, resourceSerializationService] = await Promise.all([
      container.get(InputService),
      container.get(ResourceDataRepository),
      container.get(ResourceSerializationService),
    ]);

    const deReferenceResource = async (context: string): Promise<UnknownResource> => {
      return resourceDataRepository.getActualResourceByContext(context)!;
    };

    const resources: { [key: string]: UnknownResource } = {};
    for (const resource of args) {
      resourceDataRepository.addNewResource(resource);
      if (inputService.getModuleIdFromResource(resource) === undefined) {
        inputService.registerResource(moduleId, resource);
      }
      if (save) {
        // A resource saved by an earlier call keeps what the runs since then made of it.
        if (!resourceDataRepository.getActualResourceByContext(resource.getContext())) {
          resourceDataRepository.addActualResource(await AResource.cloneResource(resource, deReferenceResource));
        }
      }

      const resourceClassName = `${(resource.constructor as typeof AResource).NODE_PACKAGE}/${resource.constructor.name}`;
      try {
        resourceSerializationService.registerClass(resourceClassName, resource.constructor);
      } catch (error) {
        if (error.message !== `Class "${resourceClassName}" is already registered!`) {
          throw error;
        }
      }

      resources[`${resourceClassName}=${resource.resourceId}`] = resource;
    }

    return resources;
  }

  /**
   * Builds a minimal {@link ATerraformResource} subclass for tests. Its `toHCL()` contributes the
   * resource to terraform as a native terraform resource (no blocks/outputs needed) so the generate
   * sweep, the terraform no-op action path, and the registration guard can all be exercised against a
   * realistic terraform resource without hand-rolling a class per spec. Pass `provider` to bind it to
   * the provider of the account and region the named properties hold.
   *
   * @internal
   */
  static createTerraformResource(
    nodeName: string,
    { provider }: { provider?: (typeof AResource)['PROVIDER'] } = {},
  ): Constructable<ATerraformResource<any, any>> {
    return class extends ATerraformResource<BaseResourceSchema, any> {
      static override readonly NODE_NAME: string = nodeName;
      static override readonly NODE_PACKAGE: string = '@octo';
      static override readonly NODE_SCHEMA = {};
      static override readonly NODE_TYPE: NodeType = NodeType.RESOURCE;
      static override readonly PROVIDER = provider;

      /**
       * @internal
       */
      constructor(
        resourceId: string,
        properties: BaseResourceSchema['properties'] = {},
        parents: UnknownResource[] = [],
      ) {
        AResource.withIdentity(resourceId);
        super(properties, parents);
      }

      /**
       * @internal
       */
      protected static override instantiate(cls: any, resource: BaseResourceSchema, parents: UnknownResource[]): any {
        return new cls(resource.resourceId, resource.properties, parents);
      }

      /**
       * @internal
       */
      override async toHCL(terraform: TerraformModuleScope): Promise<void> {
        const octoResource = terraform.addOctoTerraformResource(this);
        if (Object.keys(this.response).length > 0) {
          octoResource.output(this.response as Parameters<typeof octoResource.output>[0]);
        }
      }
    };
  }

  /**
   * @internal
   */
  static async createTestResources<S extends BaseResourceSchema[]>(
    args: {
      [K in keyof S]: Partial<Pick<S[K], 'properties' | 'response' | 'tags'>> & {
        parents?: string[] | UnknownResource[];
        resourceActions?: IUnknownResourceAction[];
        resourceContext: string;
        schema?: Constructable<S[K]>;
        terraform?: boolean;
      };
    },
    { moduleId = TEST_MODULE_ID, save = false }: { moduleId?: string; save?: boolean } = {},
  ): Promise<{ [key: string]: AResource<S[number], any> }> {
    const container = Container.getInstance();
    const [inputService, resourceDataRepository, resourceSerializationService, transactionService] = await Promise.all([
      container.get(InputService),
      container.get(ResourceDataRepository),
      container.get(ResourceSerializationService),
      container.get(TransactionService),
    ]);
    const resources: {
      [key: string]: UnknownResource | [Promise<UnknownResource>, (value: UnknownResource) => UnknownResource];
    } = {};

    const deReferenceResource = async (context: string): Promise<UnknownResource> => {
      return resourceDataRepository.getActualResourceByContext(context)!;
    };

    return args.reduce(async (accumulator: Promise<{ [key: string]: UnknownResource }>, arg) => {
      const { parents, properties, resourceContext, response, tags } = arg;
      const [resourceMeta, resourceId] = resourceContext.split('=');
      const [, NODE_NAME] = resourceMeta.split('/');

      const parentsResolved = await Promise.all(
        (parents || []).map(async (p: UnknownResource | string): Promise<UnknownResource> => {
          if (typeof p === 'string') {
            const parentResource = resourceDataRepository.getNewResourceByContext(p);
            if (!parentResource) {
              if (!Object.prototype.hasOwnProperty.call(resources, p)) {
                let promiseResolve: (value: UnknownResource) => UnknownResource;
                const promise = new Promise<UnknownResource>((resolve) => {
                  promiseResolve = resolve as (value: UnknownResource) => UnknownResource;
                });
                resources[p] = [promise, promiseResolve!];
                return promise;
              } else {
                return resources[p][0];
              }
            } else {
              return Promise.resolve(parentResource);
            }
          }
          return Promise.resolve(p);
        }),
      );

      const Resource = arg.terraform
        ? TestResources.createTerraformResource(NODE_NAME)
        : TestResources.createResource(NODE_NAME);
      Object.defineProperty(Resource, 'name', { value: NODE_NAME });

      if (arg.schema) {
        Object.defineProperty(Resource, 'NODE_SCHEMA', { configurable: true, value: arg.schema });
      }

      // Terraform resources are managed by terraform via toHCL() and cannot have resource actions.
      if (!arg.terraform) {
        try {
          transactionService.registerResourceActions(Resource, arg.resourceActions || []);
        } catch (error) {
          if (!/^Action ".*" already registered for resource ".*"!$/.test(error.message)) {
            throw error;
          }
        }
      }

      const resource = new Resource(resourceId, {}, parentsResolved);
      if (properties) {
        for (const [key, value] of Object.entries(properties)) {
          resource.properties[key] = value;
        }
      }
      if (response) {
        for (const [key, value] of Object.entries(response)) {
          resource.response[key] = value;
        }
      }
      if (tags) {
        for (const [key, value] of Object.entries(tags)) {
          resource.tags[key] = value;
        }
      }
      resourceDataRepository.addNewResource(resource);
      if (inputService.getModuleIdFromResource(resource) === undefined) {
        inputService.registerResource(moduleId, resource);
      }
      if (save) {
        // A resource saved by an earlier call keeps what the runs since then made of it.
        if (!resourceDataRepository.getActualResourceByContext(resource.getContext())) {
          resourceDataRepository.addActualResource(await AResource.cloneResource(resource, deReferenceResource));
        }
      }

      const resourceClassName = `${(resource.constructor as typeof AResource).NODE_PACKAGE}/${resource.constructor.name}`;
      try {
        resourceSerializationService.registerClass(resourceClassName, Resource);
      } catch (error) {
        if (error.message !== `Class "${resourceClassName}" is already registered!`) {
          throw error;
        }
      }

      if (resources[resourceContext] && Array.isArray(resources[resourceContext])) {
        resources[resourceContext] = (resources[resourceContext][1] as (value: UnknownResource) => UnknownResource)(
          resource,
        );
      } else {
        resources[resourceContext] = resource;
      }

      return {
        ...(await accumulator),
        [resourceContext]: resource,
      };
    }, Promise.resolve({}));
  }
}
