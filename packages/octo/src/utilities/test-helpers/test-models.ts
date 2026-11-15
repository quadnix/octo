import type { UnknownModel } from '../../app.type.js';
import { Container } from '../../functions/container/container.js';
import { getSchemaInstance } from '../../functions/schema/schema.js';
import { Account } from '../../models/account/account.model.js';
import { AccountSchema, AccountType } from '../../models/account/account.schema.js';
import { App } from '../../models/app/app.model.js';
import { AppSchema } from '../../models/app/app.schema.js';
import { Deployment } from '../../models/deployment/deployment.model.js';
import { DeploymentSchema } from '../../models/deployment/deployment.schema.js';
import { Environment } from '../../models/environment/environment.model.js';
import { EnvironmentSchema } from '../../models/environment/environment.schema.js';
import { Execution } from '../../models/execution/execution.model.js';
import { ExecutionSchema } from '../../models/execution/execution.schema.js';
import { Filesystem } from '../../models/filesystem/filesystem.model.js';
import { FilesystemSchema } from '../../models/filesystem/filesystem.schema.js';
import { Image } from '../../models/image/image.model.js';
import { ImageSchema } from '../../models/image/image.schema.js';
import { Pipeline } from '../../models/pipeline/pipeline.model.js';
import { PipelineSchema } from '../../models/pipeline/pipeline.schema.js';
import { Region } from '../../models/region/region.model.js';
import { RegionSchema } from '../../models/region/region.schema.js';
import { Server } from '../../models/server/server.model.js';
import { ServerSchema } from '../../models/server/server.schema.js';
import { Service } from '../../models/service/service.model.js';
import { ServiceSchema, ServiceType } from '../../models/service/service.schema.js';
import { Subnet } from '../../models/subnet/subnet.model.js';
import { SubnetSchema } from '../../models/subnet/subnet.schema.js';
import { InputService } from '../../services/input/input.service.js';
import { ModelSerializationService } from '../../services/serialization/model/model-serialization.service.js';
import { TEST_MODULE_ID } from './test-modules.js';
/**
 * Creates and commits test models for `TestModuleContainer`.
 *
 * @internal
 */
export class TestModels {
  /**
   * Attributes models to a module, as though the module had produced them. A module produces one model
   * of each kind.
   *
   * @internal
   */
  static async attributeToModule(models: UnknownModel[], moduleId: string = TEST_MODULE_ID): Promise<void> {
    const inputService = await Container.getInstance().get(InputService);
    for (const model of models) {
      inputService.registerModel(moduleId, model);
    }
  }

  /**
   * @internal
   */
  static async commit<T extends UnknownModel>(model: T): Promise<T> {
    const modelSerializationService = await Container.getInstance().get(ModelSerializationService);
    return (await modelSerializationService.deserialize(await modelSerializationService.serialize(model))) as T;
  }

  /**
   * @internal
   */
  static create({
    account = [],
    app = [],
    deployment = [],
    environment = [],
    execution = [],
    filesystem = [],
    image = [],
    pipeline = [],
    region = [],
    server = [],
    service = [],
    subnet = [],
  }: {
    account?: (string | Account)[];
    app?: (string | App)[];
    deployment?: (string | Deployment)[];
    environment?: (string | Environment)[];
    execution?: (string | Execution)[];
    filesystem?: (string | Filesystem)[];
    image?: (string | Image)[];
    pipeline?: (string | Pipeline)[];
    region?: (string | Region)[];
    server?: (string | Server)[];
    service?: ([string, Record<string, unknown>?, UnknownModel[]?] | Service)[];
    subnet?: (string | Subnet)[];
  }): {
    account: Account[];
    app: App[];
    deployment: Deployment[];
    environment: Environment[];
    execution: Execution[];
    filesystem: Filesystem[];
    image: Image[];
    pipeline: Pipeline[];
    region: Region[];
    server: Server[];
    service: Service[];
    subnet: Subnet[];
  } {
    const result: ReturnType<typeof TestModels.create> = {
      account: [],
      app: [],
      deployment: [],
      environment: [],
      execution: [],
      filesystem: [],
      image: [],
      pipeline: [],
      region: [],
      server: [],
      service: [],
      subnet: [],
    };

    for (const [index, entry] of app.entries()) {
      if (typeof entry !== 'string') {
        result.app[index] = entry;
        continue;
      }

      const app = new App(entry);

      getSchemaInstance(AppSchema, app.synth());
      result.app[index] = app;
    }

    for (const [index, entry] of account.entries()) {
      if (typeof entry !== 'string') {
        result.account[index] = entry;
        continue;
      }
      const [args, i] = TestModels.splitEntry(entry, index);

      const [type, id] = args.split(',') as [AccountType, string];
      if (!Object.values(AccountType).includes(type) || !id) {
        throw new Error(`Invalid account arguments: ${args}`);
      }

      const account = new Account(type, id);
      const app = result.app[i];
      app.addAccount(account);

      getSchemaInstance(AccountSchema, account.synth());
      result.account[index] = account;
    }

    for (const [index, entry] of image.entries()) {
      if (typeof entry !== 'string') {
        result.image[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const imageParts = id.split('/');
      const imageFamily = imageParts.length > 1 ? imageParts[0] : 'test';
      const imageName = imageParts.length > 1 ? imageParts[1] : id;
      const image = new Image(imageFamily, imageName);
      const account = result.account[i];
      account.addImage(image);

      getSchemaInstance(ImageSchema, image.synth());
      result.image[index] = image;
    }

    for (const [index, entry] of pipeline.entries()) {
      if (typeof entry !== 'string') {
        result.pipeline[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const pipeline = new Pipeline(id);
      const app = result.app[i];
      app.addPipeline(pipeline);

      getSchemaInstance(PipelineSchema, pipeline.synth());
      result.pipeline[index] = pipeline;
    }

    for (const [index, entry] of region.entries()) {
      if (typeof entry !== 'string') {
        result.region[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const region = new Region(id);
      const account = result.account[i];
      account.addRegion(region);

      getSchemaInstance(RegionSchema, region.synth());
      result.region[index] = region;
    }

    for (const [index, entry] of environment.entries()) {
      if (typeof entry !== 'string') {
        result.environment[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const environment = new Environment(id);
      const region = result.region[i];
      region.addEnvironment(environment);

      getSchemaInstance(EnvironmentSchema, environment.synth());
      result.environment[index] = environment;
    }

    for (const [index, entry] of filesystem.entries()) {
      if (typeof entry !== 'string') {
        result.filesystem[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const filesystem = new Filesystem(id);
      const region = result.region[i];
      region.addFilesystem(filesystem);

      getSchemaInstance(FilesystemSchema, filesystem.synth());
      result.filesystem[index] = filesystem;
    }

    for (const [index, entry] of subnet.entries()) {
      if (typeof entry !== 'string') {
        result.subnet[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const region = result.region[i];
      const subnet = new Subnet(region, id);
      region.addSubnet(subnet);

      getSchemaInstance(SubnetSchema, subnet.synth());
      result.subnet[index] = subnet;
    }

    for (const [index, entry] of server.entries()) {
      if (typeof entry !== 'string') {
        result.server[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const server = new Server(id);
      const app = result.app[i];
      app.addServer(server);

      getSchemaInstance(ServerSchema, server.synth());
      result.server[index] = server;
    }

    for (const [index, entry] of deployment.entries()) {
      if (typeof entry !== 'string') {
        result.deployment[index] = entry;
        continue;
      }
      const [id, i] = TestModels.splitEntry(entry, index);

      const deployment = new Deployment(id);
      const server = result.server[i];
      server.addDeployment(deployment);

      getSchemaInstance(DeploymentSchema, deployment.synth());
      result.deployment[index] = deployment;
    }

    for (const [index, serviceEntry] of service.entries()) {
      if (!Array.isArray(serviceEntry)) {
        result.service[index] = serviceEntry;
        continue;
      }
      const [entry, serviceProperties, parents] = serviceEntry;
      const [id, i] = TestModels.splitEntry(entry, index);
      const TestServiceClass = TestModels.createTestServiceModel(id, serviceProperties || {});
      const service = new TestServiceClass(parents ?? [result.app[i]], ServiceType.OTHER, id);

      getSchemaInstance(ServiceSchema, service.synth());
      result.service[index] = service;
    }

    for (const [index, entry] of execution.entries()) {
      if (typeof entry !== 'string') {
        result.execution[index] = entry;
        continue;
      }
      const [, i1, i2, i3] = TestModels.splitEntry(entry, index);

      const execution = new Execution(result.deployment[i1], result.environment[i2], result.subnet[i3]);

      getSchemaInstance(ExecutionSchema, execution.synth());
      result.execution[index] = execution;
    }

    return result;
  }

  /**
   * @internal
   */
  private static createTestServiceModel(
    serviceId: string,
    properties: Record<string, unknown>,
  ): new (parents: UnknownModel[], type: ServiceType, label: string) => Service {
    const TestServiceClass = class extends Service {
      /**
       * @internal
       */
      constructor(parents: UnknownModel[], type: ServiceType, label: string) {
        super(serviceId, parents, type, label);

        for (const key of Object.keys(properties)) {
          this[key] = properties[key];
        }
      }

      /**
       * @internal
       */
      override synth(): ServiceSchema {
        return {
          ...properties,
          ...super.synth(),
        };
      }
    };
    TestServiceClass['unSynth'] = async (
      service: ServiceSchema,
      deReferenceContext: (context: string) => Promise<UnknownModel>,
    ): Promise<Service> => {
      const parents = await Promise.all(service.parents.map((p) => deReferenceContext(p.context)));
      return new TestServiceClass(parents, service.type, service.label);
    };
    return TestServiceClass;
  }

  /**
   * @internal
   */
  private static splitEntry(entry: string, currentIndex: number): [string, ...number[]] {
    const parts = entry.split(':');
    if (parts.length === 1) {
      return [parts[0], currentIndex];
    }
    return [parts[0], ...parts.slice(1).map((p) => currentIndex + Number(p))];
  }
}
