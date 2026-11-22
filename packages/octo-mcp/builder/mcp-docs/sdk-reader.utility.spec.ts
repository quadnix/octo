import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, type JSONOutput, normalizePath } from 'typedoc';
import { SdkReaderUtility } from './sdk-reader.utility.js';

const SOURCE = `
/**
 * Gives an app a bucket.
 *
 * @group Modules/Service/AwsBucketService
 * @cost Billed per stored GB.
 */
export class AwsBucketServiceModule {
  /** Makes the bucket. */
  build(name: string): number {
    return name.length;
  }
}

/**
 * The inputs of \`AwsBucketServiceModule\`.
 *
 * @group Modules/Service/AwsBucketService
 *
 * @hideconstructor
 */
export class AwsBucketServiceModuleSchema {
  /** The bucket's name. */
  bucketName?: string = 'files';

  versioned = false;
}
`;

const ERRORS_SOURCE = `
/**
 * Thrown when a bucket cannot be made.
 *
 * @group Errors
 * @throws When the name is taken.
 */
export class BucketError extends Error {}
`;

describe('SdkReaderUtility UT', () => {
  let directory: string;
  let project: JSONOutput.ProjectReflection;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'octo-mcp-sdk-'));
    await writeFile(join(directory, 'index.ts'), SOURCE);
    await writeFile(join(directory, 'errors.ts'), ERRORS_SOURCE);
    await writeFile(
      join(directory, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true }, files: ['index.ts', 'errors.ts'] }),
    );
    const app = await Application.bootstrap({
      blockTags: ['@cost', '@group', '@throws'],
      entryPoints: [join(directory, 'index.ts'), join(directory, 'errors.ts')],
      logLevel: 'Error',
      skipErrorChecking: true,
      tsconfig: join(directory, 'tsconfig.json'),
    });
    project = app.serializer.projectToObject((await app.convert())!, normalizePath(directory));
  }, 30_000);

  afterAll(async () => {
    await rm(directory, { force: true, recursive: true });
  });

  // The permalinks the site would give the declarations named.
  const permalinksOf = (served: string[]): { [id: string]: string } =>
    Object.fromEntries(
      (project.children ?? [])
        .flatMap((entry) => entry.children ?? [])
        .filter(({ name }) => served.includes(name))
        .map(({ id, name }) => [id, `/sdk/x/class/${name}`]),
    );

  describe('read()', () => {
    const served = ['AwsBucketServiceModule', 'AwsBucketServiceModuleSchema', 'BucketError'];

    it('should refuse a declaration the site serves no page for', async () => {
      const sdk = { permalinks: permalinksOf(['AwsBucketServiceModule', 'AwsBucketServiceModuleSchema']), project };

      await expect(SdkReaderUtility.read(sdk)).rejects.toThrow('"BucketError" has no address on the /sdk site!');
    });

    it('should refuse a declaration without a @group', async () => {
      const ungrouped = JSON.parse(JSON.stringify(project)) as JSONOutput.ProjectReflection;
      const error = ungrouped
        .children!.flatMap((entry) => entry.children ?? [])
        .find(({ name }) => name === 'BucketError')!;
      error.comment!.blockTags = error.comment!.blockTags!.filter(({ tag }) => tag !== '@group');

      await expect(SdkReaderUtility.read({ permalinks: permalinksOf(served), project: ungrouped })).rejects.toThrow(
        '"BucketError" has no @group!',
      );
    });

    it('should refuse a module without a description', async () => {
      const undescribed = JSON.parse(JSON.stringify(project)) as JSONOutput.ProjectReflection;
      const module = undescribed
        .children!.flatMap((entry) => entry.children ?? [])
        .find(({ name }) => name === 'AwsBucketServiceModule')!;
      module.comment!.summary = [];

      await expect(SdkReaderUtility.read({ permalinks: permalinksOf(served), project: undescribed })).rejects.toThrow(
        'Module "AwsBucketServiceModule" has no description!',
      );
    });

    it('should chunk each declaration once at its permalink, in its collection and division, by address', async () => {
      const chunks = await SdkReaderUtility.read({ permalinks: permalinksOf(served), project });

      expect(chunks.map(({ address, collection, division }) => [address, collection, division])).toEqual([
        ['/sdk/x/class/BucketError', 'Errors', undefined],
        ['/sdk/x/class/AwsBucketServiceModule', 'Modules', 'Service/AwsBucketService'],
        ['/sdk/x/class/AwsBucketServiceModuleSchema', 'Modules', 'Service/AwsBucketService'],
      ]);
      expect(chunks[2].names).toEqual(['AwsBucketServiceModuleSchema', 'bucketName', 'versioned']);
    });

    it("should state a module's facts and an error's failures under their headings", async () => {
      const chunks = await SdkReaderUtility.read({ permalinks: permalinksOf(served), project });

      expect(chunks[1]).toMatchObject({ summary: 'Gives an app a bucket.', title: 'AwsBucketServiceModule' });
      expect(chunks[1].content).toContain('**Cost:** Billed per stored GB.');
      expect(chunks[0].content).toContain('**Throws:** When the name is taken.');
    });

    it("should list a schema's inputs with their defaults", async () => {
      const chunks = await SdkReaderUtility.read({ permalinks: permalinksOf(served), project });

      expect(chunks[2].content).toContain("- `bucketName?: string = 'files'` — The bucket's name.");
    });
  });
});
