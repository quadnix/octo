import { readdir, stat } from 'fs/promises';
import type { Stats } from 'node:fs';
import { join, resolve } from 'path';
import Generator, { type BaseOptions } from 'yeoman-generator';
import { ProjectIndexUtility } from '../../../../../utilities/project-index/project-index.utility.js';
import { StringUtility } from '../../../../../utilities/string/string.utility.js';

/**
 * @internal
 */
export default class extends Generator {
  private readonly modelType: string;
  private readonly moduleName: string;
  private readonly packageName: string;
  private readonly projectRootDir: string;

  /**
   * @internal
   */
  constructor(args: string[], opts: BaseOptions) {
    super(args, opts);

    this.moduleName = args[0];
    this.modelType = args[1];
    this.packageName = args[2];
    this.projectRootDir = args[3];
  }

  /**
   * @internal
   */
  end(): void {
    const targetPath = resolve(join(this.projectRootDir, 'src', 'modules', this.modelType, this.moduleName));

    this.log('✅ Your module has been generated successfully!');
    this.log(`📁 Module created at: ${targetPath}`);
    ProjectIndexUtility.addExport(
      this.projectRootDir,
      `${StringUtility.toPascalCase(this.moduleName)}Module`,
      `./modules/${this.modelType}/${this.moduleName}/index.js`,
    );
    ProjectIndexUtility.addExport(
      this.projectRootDir,
      `${StringUtility.toPascalCase(this.moduleName)}ModuleSchema`,
      `./modules/${this.modelType}/${this.moduleName}/index.schema.js`,
    );

    this.log('📦 Next steps:');
    this.log(`   Update index.schema.ts`);
    this.log(`   Implement the logic in ${this.moduleName}.module.ts`);
    this.log('   Address all "Fix me" in generated files');
  }

  /**
   * @internal
   */
  async initializing(): Promise<void> {
    const targetPath = resolve(join(this.projectRootDir, 'src', 'modules', this.modelType, this.moduleName));

    // Check if directory already exists and is not empty.
    let targetPathStat: Stats | undefined;
    try {
      targetPathStat = await stat(targetPath);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
    if (targetPathStat?.isDirectory()) {
      const files = await readdir(targetPath, { withFileTypes: true });
      if (files.filter((f) => f.isFile()).length > 0) {
        throw new Error(`Directory '${targetPath}' already exists and is not empty!`);
      }
    }

    // Set the destination root to the module directory.
    this.destinationRoot(targetPath);
  }

  /**
   * @internal
   */
  async writing(): Promise<void> {
    // Create the module file
    this.fs.copyTpl(this.templatePath('module.ts.ejs'), this.destinationPath(`${this.moduleName}.module.ts`), {
      modelTypePascal: StringUtility.toPascalCase(this.modelType),
      moduleNamePascal: StringUtility.toPascalCase(this.moduleName),
      packageName: this.packageName,
    });

    // Create index.schema.ts
    this.fs.copyTpl(this.templatePath('index.schema.ts.ejs'), this.destinationPath('index.schema.ts'), {
      modelTypePascal: StringUtility.toPascalCase(this.modelType),
      moduleNamePascal: StringUtility.toPascalCase(this.moduleName),
    });

    // Create index.ts
    this.fs.copyTpl(this.templatePath('index.ts.ejs'), this.destinationPath('index.ts'), {
      moduleName: this.moduleName,
      moduleNamePascal: StringUtility.toPascalCase(this.moduleName),
    });
  }
}
