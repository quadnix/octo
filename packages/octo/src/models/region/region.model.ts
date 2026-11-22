import { strict as assert } from 'assert';
import type { UnknownModel } from '../../app.type.js';
import { Model } from '../../decorators/model.decorator.js';
import { ModelError } from '../../errors/index.js';
import { Environment } from '../environment/environment.model.js';
import type { Filesystem } from '../filesystem/filesystem.model.js';
import { AModel } from '../model.abstract.js';
import type { Subnet } from '../subnet/subnet.model.js';
import { RegionSchema } from './region.schema.js';

/**
 * A Region model is a physical geographical area where the app can be deployed.
 * Typically, for redundancy and low latency, an app is deployed in multiple regions.
 * Therefore, it's common to have multiple region nodes under the app.
 *
 * @example
 * ```ts
 * const region = new Region('us-east-1');
 * ```
 *
 * @group Models/Region
 *
 * @see Definition of [Default Models](/docs/fundamentals/models#default-models).
 */
@Model<Region>('@octo', 'region', RegionSchema)
export class Region extends AModel<RegionSchema, Region> {
  /**
   * The region's id in octo, unique in its account, e.g. `eu-west-1`.
   */
  readonly regionId: string;

  /**
   * @param regionId The ID of the region, unique within its account.
   */
  constructor(regionId: string) {
    super();
    this.regionId = regionId;
  }

  /**
   * @internal
   */
  static override async unSynth(
    region: RegionSchema,
    deReferenceContext: (context: string) => Promise<UnknownModel>,
  ): Promise<Region> {
    assert(!!deReferenceContext);

    return new Region(region.regionId);
  }

  /**
   * To add an {@link Environment}.
   */
  addEnvironment(environment: Environment): void {
    const childrenDependencies = this.getChildren('environment');
    if (!childrenDependencies['environment']) childrenDependencies['environment'] = [];

    // Check for duplicates.
    const environments = childrenDependencies['environment'].map((d) => d.to);
    if (environments.find((e: Environment) => e.environmentName === environment.environmentName)) {
      throw new ModelError('Environment already exists!', this);
    }
    this.addChild('regionId', environment, 'environmentName');
  }

  /**
   * To add a {@link Filesystem}.
   */
  addFilesystem(filesystem: Filesystem): void {
    const childrenDependencies = this.getChildren('filesystem');
    if (!childrenDependencies['filesystem']) childrenDependencies['filesystem'] = [];

    // Check for duplicates.
    const filesystems = childrenDependencies['filesystem'].map((d) => d.to);
    if (filesystems.find((f: Filesystem) => f.filesystemName === filesystem.filesystemName)) {
      throw new ModelError('Filesystem already exists!', this);
    }
    this.addChild('regionId', filesystem, 'filesystemName');
  }

  /**
   * To add a {@link Subnet}.
   */
  addSubnet(subnet: Subnet): void {
    const childrenDependencies = this.getChildren('subnet');
    if (!childrenDependencies['subnet']) childrenDependencies['subnet'] = [];

    // Check for duplicates.
    const subnets = childrenDependencies['subnet'].map((d) => d.to);
    if (subnets.find((z: Subnet) => z.subnetId === subnet.subnetId)) {
      throw new ModelError('Subnet already exists!', this);
    }
    this.addChild('regionId', subnet, 'subnetId');
  }

  /**
   * @internal
   */
  override setContext(): string | undefined {
    const parents = this.getParents();
    const account = parents['account']?.[0]?.to;
    if (!account) {
      return undefined;
    }
    return [`${(this.constructor as typeof Region).NODE_NAME}=${this.regionId}`, account.getContext()].join(',');
  }

  /**
   * @internal
   */
  override synth(): RegionSchema {
    return {
      regionId: this.regionId,
    };
  }
}
