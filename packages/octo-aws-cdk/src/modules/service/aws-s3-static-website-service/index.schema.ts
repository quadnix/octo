import { type Region, RegionSchema, Schema, Validate } from '@quadnix/octo';
import { AwsServerlessRegionAnchorSchema } from '../../../anchors/aws-region/aws-serverless-region.anchor.schema.js';

/**
 * `AwsS3StaticWebsiteServiceModuleSchema` is the input schema for the `AwsS3StaticWebsiteServiceModule` module:
 * the bucket serving the website, and the local files it serves.
 *
 * @group Modules/Service/AwsS3StaticWebsiteService
 *
 * @hideconstructor
 *
 * @see {@link AwsS3StaticWebsiteServiceModule} to learn more about the `AwsS3StaticWebsiteServiceModule` module.
 */
export class AwsS3StaticWebsiteServiceModuleSchema {
  /**
   * The bucket's name, unique across every AWS account: 3 to 63 lowercase letters, digits, dots and
   * hyphens. The website is served at the bucket's website endpoint, which carries this name.
   */
  @Validate({ options: { minLength: 1 } })
  bucketName = Schema<string>();

  /**
   * The local directory holding the website's files, relative to the project root. The bucket is kept
   * in step with it: a new or changed file is uploaded, and a removed one is deleted from the bucket.
   */
  @Validate({ options: { minLength: 1 } })
  directoryPath = Schema<string>();

  /**
   * A function choosing which files under the directory are uploaded: given a file's path, it returns
   * `true` to upload it, e.g. to leave out `.DS_Store`. Only TypeScript can pass a function; `octo.yaml`
   * cannot.
   */
  @Validate({
    destruct: (value: AwsS3StaticWebsiteServiceModuleSchema['filter']): ((filePath: string) => boolean)[] => {
      const subjects: ((filePath: string) => boolean)[] = [];
      if (value) {
        subjects.push(value);
      }
      return subjects;
    },
    options: {
      custom: (value: (filePath: string) => boolean): boolean => typeof value === 'function',
    },
  })
  filter? = Schema<((filePath: string) => boolean) | null>(null);

  /**
   * The region the website bucket is created in, as produced by the `AwsServerlessRegionModule` module.
   */
  @Validate([
    {
      options: {
        isModel: { anchors: [{ schema: AwsServerlessRegionAnchorSchema }], NODE_NAME: 'region' },
      },
    },
    {
      destruct: (value: AwsS3StaticWebsiteServiceModuleSchema['region']): [RegionSchema] => [value.synth()],
      options: { isSchema: { schema: RegionSchema } },
    },
  ])
  region = Schema<Region>();

  /**
   * One directory or file within `directoryPath` to upload instead of all of it. Its path is kept in its
   * key: `subdirectory/file.html` uploads only that file, served at `/subdirectory/file.html`.
   */
  @Validate({
    destruct: (value: AwsS3StaticWebsiteServiceModuleSchema['subDirectoryOrFilePath']): string[] => {
      const subjects: string[] = [];
      if (value) {
        subjects.push(value);
      }
      return subjects;
    },
    options: { minLength: 1 },
  })
  subDirectoryOrFilePath? = Schema<string | null>(null);

  /**
   * A function giving each uploaded file its key in the bucket: given the file's path, it returns the
   * key, e.g. to drop an `.html` extension. Only TypeScript can pass a function; `octo.yaml` cannot.
   */
  @Validate({
    destruct: (value: AwsS3StaticWebsiteServiceModuleSchema['transform']): ((filePath: string) => string)[] => {
      const subjects: ((filePath: string) => string)[] = [];
      if (value) {
        subjects.push(value);
      }
      return subjects;
    },
    options: {
      custom: (value: (filePath: string) => string): boolean => typeof value === 'function',
    },
  })
  transform? = Schema<((filePath: string) => string) | null>(null);
}
