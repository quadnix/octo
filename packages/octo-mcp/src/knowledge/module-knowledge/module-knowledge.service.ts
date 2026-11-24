import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { ProjectIndexUtility } from '@quadnix/octo-build/project-index';
import type TypeScript from 'typescript';
import type { CompilerOptions, SourceFile } from 'typescript';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { KnowledgeIndexService } from '../knowledge-index/knowledge-index.service.js';
import type { KnowledgeChunk, KnowledgeCollection } from '../knowledge-index/knowledge-index.type.js';

/**
 * What the size and modification time of each file an indexing read, and each library's version, were when it ran:
 * a file by its absolute path, as `<size>:<modification time>`, or `absent`; a library by its name.
 */
type Fingerprint = { files: { [path: string]: string }; libraries: { [name: string]: string } };

/**
 * One project's code as it was indexed: its chunks, when, what was read and what could not be, and the fingerprint
 * to tell whether a source changed since.
 */
export type IndexedModules = {
  chunks: KnowledgeChunk[];
  /**
   * Each collection the chunks are in, in their order, with how many entries it holds.
   */
  collections: KnowledgeCollection[];
  fingerprint: Fingerprint;
  indexedAt: number;
  /**
   * Each source read: the project's index, by its path in the project, and each library, as `<name>@<version>`.
   */
  read: string[];
  /**
   * Each source not read, and why.
   */
  unread: string[];
};

/**
 * A project's own modules and its octo libraries, read with TypeDoc on demand and kept in memory for the server's
 * life: the project's code from the `src/index.ts` octo's `create-*` commands keep, each declaration at
 * `project:<file declaring it>#<Name>`, and every package its `package.json` depends on that depends on `@quadnix/octo`, whole, from the
 * module TypeScript resolves for it, at `package:<name>#<Name>`. Each declaration is in the collection its `@group`
 * area names, divided by the rest of the group; one without a `@group` is in `Ungrouped`. The server writes nothing
 * into the project.
 */
export class ModuleKnowledgeService {
  /**
   * Octo's own packages, whose knowledge the server ships, so none is read from a project.
   */
  static readonly SHIPPED_PACKAGES = [
    '@quadnix/octo',
    '@quadnix/octo-aws-cdk',
    '@quadnix/octo-build',
    '@quadnix/octo-event-listeners',
    '@quadnix/octo-mcp',
  ];

  /**
   * The collection of a declaration without a `@group`.
   */
  static readonly UNGROUPED_COLLECTION = 'Ungrouped';

  private readonly indexes = new Map<string, IndexedModules>();

  /**
   * The chunks of the project's code as last indexed, and the map's section on them: when they were indexed in this
   * server's life, or that they are not yet, and each source changed since.
   */
  async describe(projectDirectory: string): Promise<{ chunks: KnowledgeChunk[]; map: string[] }> {
    const map = ['## Code: modules and libraries'];
    const indexed = this.indexes.get(resolve(projectDirectory));
    if (!indexed) {
      map.push("Not indexed in this server's life yet; `index_modules` indexes them.");
      return { chunks: [], map };
    }

    // Say when they were indexed, and what changed since.
    const changed = await this.findChanges(projectDirectory, indexed.fingerprint);
    map.push(
      `Indexed ${AnswerUtility.formatInstant(indexed.indexedAt)}, in this server's life, from ` +
        `${indexed.read.join(', ') || 'nothing'}.`,
      ...indexed.unread.map((line) => `Not read: ${line}.`),
      changed.length > 0
        ? `Changed since: ${changed.join(', ')}. \`index_modules\` indexes them again.`
        : 'No source changed since.',
    );

    // List each collection with its entry count.
    map.push(
      ...indexed.collections.map(
        ({ entries, name }) => `- ${name}, ${AnswerUtility.count(entries, 'entry', 'entries')}`,
      ),
    );
    return { chunks: indexed.chunks, map };
  }

  /**
   * Reads the project's code with TypeDoc, keeps it for the server's life in place of what was indexed before, and
   * answers it.
   *
   * @throws When the project's `tsconfig.json` is not one TypeScript reads, with TypeScript's message.
   */
  async index(projectDirectory: string): Promise<IndexedModules> {
    const ts = (await import('typescript')).default;
    const { Application, OptionDefaults } = await import('typedoc');
    const { DeclarationReaderUtility } = await import('../declaration-reader/declaration-reader.utility.js');

    // Pick the sources: the project's index, and each library's module as TypeScript resolves it.
    const indexPath = ProjectIndexUtility.indexPathOf(projectDirectory);
    const options = this.readCompilerOptions(ts, projectDirectory);
    const unread: string[] = [];
    const sources: { addressOf: (name: string, file: string) => string; file?: string; source: string }[] = [];
    if (existsSync(indexPath)) {
      sources.push({
        addressOf: (name, file): string => `project:${relative(projectDirectory, file)}#${name}`,
        file: indexPath,
        source: relative(projectDirectory, indexPath),
      });
    } else {
      unread.push(`the project has no ${relative(projectDirectory, indexPath)}`);
    }
    const libraries = await this.findLibraries(projectDirectory);
    for (const { name, version } of libraries) {
      sources.push({
        addressOf: (declarationName): string => `package:${name}#${declarationName}`,
        file: ts.resolveModuleName(name, indexPath, options, ts.sys).resolvedModule?.resolvedFileName,
        source: `${name}@${version}`,
      });
    }

    // Read every source in one program, keeping each TypeScript reads.
    const program = ts.createProgram({
      options: { ...options, noEmit: true },
      rootNames: sources.flatMap(({ file }) => (file ? [file] : [])),
    });
    const entries: { addressOf: (name: string, file: string) => string; file: string; sourceFile: SourceFile }[] = [];
    const read: string[] = [];
    for (const { addressOf, file, source } of sources) {
      const sourceFile = file ? program.getSourceFile(file) : undefined;
      if (!file || !sourceFile) {
        unread.push(`${source} has no types TypeScript reads`);
        continue;
      }
      entries.push({ addressOf, file, sourceFile });
      read.push(source);
    }

    // Convert each source on its own, and chunk its declarations.
    const app = await Application.bootstrap(
      {
        blockTags: [...OptionDefaults.blockTags, ...Object.keys(DeclarationReaderUtility.FACT_TAGS)] as `@${string}`[],
        excludeInternal: true,
        excludePrivate: true,
        excludeProtected: true,
        logLevel: 'Error',
        skipErrorChecking: true,
      },
      [],
    );
    const chunks: KnowledgeChunk[] = [];
    for (const { addressOf, file, sourceFile } of entries) {
      const project = app.converter.convert([{ displayName: file, program, sourceFile }]);
      for (const declaration of DeclarationReaderUtility.declarationsOf(project)) {
        const address = addressOf(declaration.name, declaration.sources?.[0]?.fullFileName ?? file);
        chunks.push(DeclarationReaderUtility.chunk(declaration, address, ModuleKnowledgeService.UNGROUPED_COLLECTION));
      }
    }
    chunks.sort((a, b) => a.collection.localeCompare(b.collection) || a.address.localeCompare(b.address));

    // Fingerprint every file read outside a package, and each library's version.
    const files = [
      indexPath,
      ...program
        .getSourceFiles()
        .filter((sourceFile) => !program.isSourceFileDefaultLibrary(sourceFile))
        .map(({ fileName }) => resolve(fileName))
        .filter((fileName) => !fileName.split(sep).includes('node_modules')),
    ];
    const fingerprint = await this.takeFingerprint(files, libraries);

    const { collections } = new KnowledgeIndexService(chunks);
    const indexed: IndexedModules = { chunks, collections, fingerprint, indexedAt: Date.now(), read, unread };
    this.indexes.set(resolve(projectDirectory), indexed);
    return indexed;
  }

  /**
   * Each source changed since `fingerprint` was taken: a file by its path in the project, a library by its name.
   */
  private async findChanges(projectDirectory: string, fingerprint: Fingerprint): Promise<string[]> {
    const stamps = await Promise.all(
      Object.entries(fingerprint.files).map(async ([path, stamp]) => ({
        path,
        same: (await this.stamp(path)) === stamp,
      })),
    );
    const changed = stamps.filter(({ same }) => !same).map(({ path }) => relative(projectDirectory, path));

    const libraries = Object.fromEntries(
      (await this.findLibraries(projectDirectory)).map(({ name, version }) => [name, version]),
    );
    for (const name of [...new Set([...Object.keys(fingerprint.libraries), ...Object.keys(libraries)])].sort()) {
      if (fingerprint.libraries[name] !== libraries[name]) {
        changed.push(`${name} (${fingerprint.libraries[name] ?? 'not installed'} → ${libraries[name] ?? 'removed'})`);
      }
    }
    return changed;
  }

  /**
   * Every package the project's `package.json` depends on that depends on `@quadnix/octo`, but octo's own.
   */
  private async findLibraries(projectDirectory: string): Promise<{ name: string; version: string }[]> {
    const packages = await ProjectUtility.findPackagesDependingOn(projectDirectory, '@quadnix/octo');
    return packages.filter(({ name }) => !ModuleKnowledgeService.SHIPPED_PACKAGES.includes(name));
  }

  /**
   * The compiler options the project's `tsconfig.json` gives, as TypeScript finds it; none without one.
   *
   * @throws When the `tsconfig.json` is not one TypeScript reads, with TypeScript's message.
   */
  private readCompilerOptions(ts: typeof TypeScript, projectDirectory: string): CompilerOptions {
    const configPath = ts.findConfigFile(projectDirectory, ts.sys.fileExists);
    if (!configPath) {
      return {};
    }
    return ts.getParsedCommandLineOfConfigFile(
      configPath,
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
          throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
        },
      },
    )!.options;
  }

  /**
   * A file's size and modification time, as `<size>:<modification time>`, or `absent`.
   */
  private async stamp(path: string): Promise<string> {
    try {
      const { mtimeMs, size } = await stat(path);
      return `${size}:${mtimeMs}`;
    } catch {
      return 'absent';
    }
  }

  /**
   * Each of `files` as it is now, and each of `libraries` by its version.
   */
  private async takeFingerprint(files: string[], libraries: { name: string; version: string }[]): Promise<Fingerprint> {
    return {
      files: Object.fromEntries(
        await Promise.all([...new Set(files)].map(async (path) => [path, await this.stamp(path)])),
      ),
      libraries: Object.fromEntries(libraries.map(({ name, version }) => [name, version])),
    };
  }
}
