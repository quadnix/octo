import { strict as assert } from 'assert';
import type { UnknownModel } from '../../app.type.js';
import { Model } from '../../decorators/model.decorator.js';
import { ModelError } from '../../errors/index.js';
import { Deployment } from '../deployment/deployment.model.js';
import { AModel } from '../model.abstract.js';
import { ServerSchema } from './server.schema.js';

/**
 * A Server model is a representation of one logical service.
 * E.g. website, backend, database, payment-service, etc.
 *
 * @example
 * ```ts
 * const server = new Server('backend');
 * ```
 *
 * @group Models/Server
 *
 * @see Definition of [Default Models](/docs/fundamentals/models#default-models).
 */
@Model<Server>('@octo', 'server', ServerSchema)
export class Server extends AModel<ServerSchema, Server> {
  /**
   * The server's name, unique in the app, e.g. `checkout`.
   */
  readonly serverKey: string;

  /**
   * @param serverKey The name of the server, unique within the app.
   */
  constructor(serverKey: string) {
    super();
    this.serverKey = serverKey;
  }

  /**
   * @internal
   */
  static override async unSynth(
    server: ServerSchema,
    deReferenceContext: (context: string) => Promise<UnknownModel>,
  ): Promise<Server> {
    assert(!!deReferenceContext);

    return new Server(server.serverKey);
  }

  /**
   * To add a {@link Deployment}.
   */
  addDeployment(deployment: Deployment): void {
    const childrenDependencies = this.getChildren('deployment');
    if (!childrenDependencies['deployment']) childrenDependencies['deployment'] = [];

    // Check for duplicates.
    const deployments = childrenDependencies['deployment'].map((d) => d.to);
    if (deployments.find((d: Deployment) => d.deploymentTag === deployment.deploymentTag)) {
      throw new ModelError('Deployment already exists!', this);
    }
    this.addChild('serverKey', deployment, 'deploymentTag');
  }

  /**
   * @internal
   */
  override setContext(): string | undefined {
    const parents = this.getParents();
    const app = parents['app']?.[0]?.to;
    if (!app) {
      return undefined;
    }
    return [`${(this.constructor as typeof Server).NODE_NAME}=${this.serverKey}`, app.getContext()].join(',');
  }

  /**
   * @internal
   */
  override synth(): ServerSchema {
    return {
      serverKey: this.serverKey,
    };
  }
}
