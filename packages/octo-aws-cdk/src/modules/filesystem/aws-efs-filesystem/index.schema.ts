import { type Region, RegionSchema, Schema, Validate } from '@quadnix/octo';
import { AwsRegionAnchorSchema } from '../../../anchors/aws-region/aws-region.anchor.schema.js';

/**
 * `AwsEfsFilesystemModuleSchema` is the input schema for the `AwsEfsFilesystemModule` module: a shared
 * filesystem in a region, named for the containers that mount it.
 *
 * @group Modules/Filesystem/AwsEfsFilesystem
 *
 * @hideconstructor
 *
 * @see {@link AwsEfsFilesystemModule} to learn more about the `AwsEfsFilesystemModule` module.
 */
export class AwsEfsFilesystemModuleSchema {
  /**
   * The filesystem's name, unique in its region. A container mounts it at `/mnt/<filesystemName>`.
   */
  @Validate({ options: { minLength: 1 } })
  filesystemName = Schema<string>();

  /**
   * The region the filesystem is in, from `AwsSingleAzRegionModule` or `AwsMultiAzRegionModule`.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsRegionAnchorSchema }], NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsEfsFilesystemModuleSchema['region']): [RegionSchema] => [value.synth()],
      options: {
        isSchema: { schema: RegionSchema },
      },
    },
  ])
  region = Schema<Region>();
}
