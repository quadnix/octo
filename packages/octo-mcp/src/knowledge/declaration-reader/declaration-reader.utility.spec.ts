import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Application, type DeclarationReflection, OptionDefaults } from 'typedoc';
import { DeclarationReaderUtility } from './declaration-reader.utility.js';

const SOURCE = `
/**
 * Gives an app a bucket.
 *
 * @group Modules/Service/AwsBucketService
 * @cost Billed per stored GB.
 */
export class AwsBucketServiceModule {}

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
}

/**
 * Thrown when a bucket cannot be made.
 *
 * @throws When the name is taken.
 */
export class BucketError extends Error {}

/**
 * The flags of a bucket command.
 *
 * @group CLI/bucket
 */
export type BucketCommandArguments = {
  /** The bucket's name. */
  name: string;
};

/**
 * The bucket command.
 *
 * @group CLI/bucket
 */
export const bucketCommand = { command: 'bucket', describe: 'Makes a bucket.' };

/**
 * The names a bucket may take.
 *
 * @group CLI/bucket
 */
export type BucketName = 'files' | 'logs';

/**
 * The tags of a bucket.
 *
 * @group CLI/bucket
 */
export type BucketTags = { [key: string]: string };

/**
 * Makes a bucket.
 *
 * @group CLI/bucket
 */
export type BucketMaker = (name: string) => void;
`;

describe('DeclarationReaderUtility UT', () => {
  let directory: string;
  let declarations: { [name: string]: DeclarationReflection };

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'octo-mcp-declarations-'));
    await writeFile(join(directory, 'index.ts'), SOURCE);
    const app = await Application.bootstrap(
      {
        blockTags: [...OptionDefaults.blockTags, '@cost'],
        entryPoints: [join(directory, 'index.ts')],
        logLevel: 'Error',
        skipErrorChecking: true,
      },
      [],
    );
    const project = (await app.convert())!;
    declarations = Object.fromEntries(
      DeclarationReaderUtility.declarationsOf(project).map((declaration) => [declaration.name, declaration]),
    );
  }, 30_000);

  afterAll(async () => {
    await rm(directory, { force: true, recursive: true });
  });

  describe('chunk()', () => {
    it('should refuse a declaration without a @group when no collection takes it', () => {
      expect(() => DeclarationReaderUtility.chunk(declarations.BucketError, 'x')).toThrow(
        '"BucketError" has no @group!',
      );
    });

    it('should put a declaration without a @group into the collection given for it', () => {
      expect(DeclarationReaderUtility.chunk(declarations.BucketError, 'x', 'Ungrouped')).toMatchObject({
        collection: 'Ungrouped',
        title: 'BucketError',
      });
    });

    it("should state a module's facts and an error's failures under their headings", () => {
      const module = DeclarationReaderUtility.chunk(declarations.AwsBucketServiceModule, 'x');
      const error = DeclarationReaderUtility.chunk(declarations.BucketError, 'x', 'Ungrouped');

      expect(module).toMatchObject({
        collection: 'Modules',
        division: 'Service/AwsBucketService',
        summary: 'Gives an app a bucket.',
      });
      expect(module.content).toContain('**Cost:** Billed per stored GB.');
      expect(error.content).toContain('**Throws:** When the name is taken.');
    });

    it('should name an object literal of members by its name alone, and any other type with its type', () => {
      const header = (name: string): string =>
        DeclarationReaderUtility.chunk(declarations[name], 'x').content.split('\n')[1];

      expect(header('BucketCommandArguments')).toBe('type alias BucketCommandArguments');
      expect(header('bucketCommand')).toBe('variable bucketCommand');
      expect(header('BucketName')).toBe('type alias BucketName: "files" | "logs"');
      expect(header('BucketTags')).toBe('type alias BucketTags: { [key: string]: string }');
      expect(header('BucketMaker')).toBe('type alias BucketMaker: (name: string) => void');
    });

    it("should list a schema's inputs with their defaults", () => {
      const schema = DeclarationReaderUtility.chunk(declarations.AwsBucketServiceModuleSchema, 'x');

      expect(schema.names).toEqual(['AwsBucketServiceModuleSchema', 'bucketName']);
      expect(schema.content).toContain("- `bucketName?: string = 'files'` — The bucket's name.");
    });
  });
});
