import { AModule, type Account, type Filesystem, Module } from '@quadnix/octo';
import { AwsEfsAnchor } from '../../../anchors/aws-efs/aws-efs.anchor.js';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';
import { AwsEfsFilesystemModuleSchema } from './index.schema.js';
import { AwsEfsFilesystem } from './models/filesystem/index.js';

/**
 * `AwsEfsFilesystemModule` is an EFS-based AWS filesystem module
 * that provides an implementation for the `Filesystem` model.
 * This module creates AWS EFS (Elastic File System) filesystems
 * that can be mounted and shared across multiple containers and services.
 * It provides persistent, scalable file storage for containerized applications.
 *
 * @cost EFS bills the data stored per GB-month, about $0.30 for Standard storage in us-east-1, with throughput
 * included. An empty filesystem costs nothing.
 *
 * @downtime A replacement deletes the filesystem and creates an empty one; whatever mounts it loses its files
 * meanwhile.
 *
 * @example
 * TypeScript
 * ```ts
 * import { type Region, stub } from '@quadnix/octo';
 * import { AwsEfsFilesystemModule } from '@quadnix/octo-aws-cdk/modules/filesystem/aws-efs-filesystem';
 *
 * octo.loadModule(AwsEfsFilesystemModule, 'my-filesystem-module', {
 *   filesystemName: 'shared-data',
 *   region: stub<Region>('${{my-region-module.model.region}}')
 * });
 * ```
 *
 * @group Modules/Filesystem/AwsEfsFilesystem
 *
 * @keywords shared filesystem, network file system, nfs, persistent volume, shared storage for containers
 *
 * @limit The filesystem is not encrypted at rest and has no automatic backups.
 *
 * @limit Throughput bursts in proportion to the data stored, so a nearly empty filesystem has little baseline
 * throughput.
 *
 * @losesData Deleting the module, or a change that replaces the filesystem, deletes every file on it, which octo
 * cannot put back.
 *
 * @reference Resources {@link EfsSchema}
 *
 * @replaces Changing `filesystemName` or `region` replaces the filesystem.
 *
 * @see {@link AwsEfsFilesystemModuleSchema} for the input schema.
 * @see {@link AModule} to learn more about modules.
 * @see [Filesystem](/sdk/octo/class/Filesystem) to learn more about the `Filesystem` model.
 */
@Module<AwsEfsFilesystemModule>('@octo', AwsEfsFilesystemModuleSchema)
export class AwsEfsFilesystemModule extends AModule<AwsEfsFilesystemModuleSchema, Filesystem> {
  /**
   * Creates the filesystem in its region, and anchors it so a subnet module can mount it.
   */
  async onInit(inputs: AwsEfsFilesystemModuleSchema): Promise<AwsEfsFilesystem> {
    const region = inputs.region;

    // Create a new filesystem.
    const filesystem = new AwsEfsFilesystem(inputs.filesystemName);
    region.addFilesystem(filesystem);

    // Add anchors.
    filesystem.addAnchor(new AwsEfsAnchor('AwsEfsAnchor', { filesystemName: inputs.filesystemName }, filesystem));

    return filesystem;
  }

  /**
   * Resolves the account and region this filesystem is created in.
   */
  override async registerMetadata(
    inputs: AwsEfsFilesystemModuleSchema,
  ): Promise<{ awsAccountId: string; awsRegionId: string }> {
    const region = inputs.region;
    const account = region.getParents()['account'][0].to as Account;

    // Get AWS Region ID.
    const [matchingAnchor] = await region.getAnchorsMatchingSchema(AwsRegionAnchorSchema, [], {
      searchBoundaryMembers: false,
    });
    const awsRegionId = matchingAnchor.getSchemaInstance().properties.awsRegionId;

    return {
      awsAccountId: account.accountId,
      awsRegionId,
    };
  }
}
