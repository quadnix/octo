import { readdir } from 'fs/promises';
import type { Dirent } from 'node:fs';
import { join, resolve } from 'path';
import Generator, { type BaseOptions } from 'yeoman-generator';
import { ProjectIndexUtility } from '../../../../../utilities/project-index/project-index.utility.js';
import { StringUtility } from '../../../../../utilities/string/string.utility.js';

/**
 * @internal
 */
export default class extends Generator {
  private readonly anchorFamily: string;
  private readonly anchorName: string;
  private readonly isModelAnchor: boolean;
  private readonly modelType: string;
  private readonly packageName: string;

  private readonly projectRootDir: string;

  /**
   * @internal
   */
  constructor(args: string[], opts: BaseOptions) {
    super(args, opts);

    this.anchorName = args[0];
    this.anchorFamily = args[1];
    this.modelType = args[2];
    this.packageName = args[3];
    this.projectRootDir = args[4];

    // Determine if this is a model anchor or overlay anchor.
    this.isModelAnchor = StringUtility.AVAILABLE_MODEL_TYPES.includes(this.modelType as any);
  }

  /**
   * @internal
   */
  end(): void {
    const targetPath = resolve(join(this.projectRootDir, 'src', 'anchors', this.anchorFamily));

    this.log('✅ Your anchor has been generated successfully!');
    this.log(`📁 Anchor created at: ${targetPath}`);
    ProjectIndexUtility.addImport(this.projectRootDir, `./anchors/${this.anchorFamily}/${this.anchorName}.anchor.js`);

    this.log('📦 Next steps:');
    this.log(`   Address all "Fix me" in generated files`);
  }

  /**
   * @internal
   */
  async initializing(): Promise<void> {
    const targetPath = resolve(join(this.projectRootDir, 'src', 'anchors', this.anchorFamily));

    // Check if anchors already exists. A missing directory is the normal case - it is every first
    // anchor in a family - so it reads as "nothing to collide with", not as an error.
    let targetPathContents: Dirent[] = [];
    try {
      targetPathContents = await readdir(targetPath, { withFileTypes: true });
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
    for (const file of targetPathContents) {
      if (
        file.isFile() &&
        (file.name === `${this.anchorName}.anchor.ts` || file.name === `${this.anchorName}.anchor.schema.ts`)
      ) {
        throw new Error(`Anchor '${this.anchorName}' already exists!`);
      }
    }

    // Set the destination root to the anchor directory.
    this.destinationRoot(targetPath);
  }

  /**
   * @internal
   */
  async writing(): Promise<void> {
    // Create the anchor file.
    this.fs.copyTpl(
      this.templatePath('anchors/anchor/anchor.ts.ejs'),
      this.destinationPath(`${this.anchorName}.anchor.ts`),
      {
        anchorName: this.anchorName,
        anchorNamePascal: StringUtility.toPascalCase(this.anchorName),
        packageName: this.packageName,
      },
    );

    // Create schema file.
    this.fs.copyTpl(
      this.templatePath('anchors/anchor/anchor.schema.ts.ejs'),
      this.destinationPath(`${this.anchorName}.anchor.schema.ts`),
      {
        anchorFamilyPascal: StringUtility.toPascalCase(this.anchorFamily),
        anchorNamePascal: StringUtility.toPascalCase(this.anchorName),
        isModelAnchor: this.isModelAnchor,
        modelTypePascal: StringUtility.toPascalCase(this.modelType),
      },
    );
  }
}
