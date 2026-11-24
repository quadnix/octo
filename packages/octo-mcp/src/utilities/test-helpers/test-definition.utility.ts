import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Writes the smallest definition file the CLI reads, for a spec's project.
 *
 * @internal
 */
export class TestDefinitionUtility {
  /**
   * Writes `octo.yaml` into `directory` with one module, never imported, and `stateProvider` as its state provider, and
   * `env` when given.
   */
  static async write(
    directory: string,
    stateProvider: { [key: string]: unknown },
    env: { key: string; kind: 'string'; value: string }[] = [],
  ): Promise<void> {
    const definition = {
      env,
      imports: [{ className: 'AppModule', importPath: './app.module.js' }],
      modules: [{ moduleClass: 'AppModule', moduleId: 'app-module', moduleInputs: {} }],
      settings: { stateProvider },
      terraform: { providers: [], requiredProviders: {}, requiredVersion: '1.6.0' },
      version: 1,
    };
    await writeFile(join(directory, 'octo.yaml'), JSON.stringify(definition, null, 2));
  }
}
