import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { KnowledgeChunk } from '../../packages/octo-mcp/src/knowledge/knowledge-index.js';

/**
 * Reads every error message the published packages throw, from their source.
 */
export class ErrorReaderUtility {
  /**
   * The published packages whose errors ship, as directories under `packages/`.
   */
  static readonly ERROR_PACKAGES = ['octo', 'octo-aws-cdk', 'octo-build', 'octo-event-listeners', 'octo-mcp'];

  static readonly ERROR_PATTERN = /new (\w*Error)\(\s*(['`])((?:\\.|(?!\2)[^\\])*)\2/gs;

  static readonly SOURCE_PATTERN = /(?<!\.(?:spec|ispec|e2e-spec))\.ts$/;

  /**
   * One chunk per file that throws, listing every message it throws.
   */
  static read(rootDirectory: string): KnowledgeChunk[] {
    const chunks: KnowledgeChunk[] = [];
    for (const name of this.ERROR_PACKAGES) {
      const sourceDirectory = join(rootDirectory, 'packages', name, 'src');
      const files = readdirSync(sourceDirectory, { recursive: true })
        .map((file) => String(file))
        .filter((file) => this.SOURCE_PATTERN.test(file))
        .sort();
      for (const file of files) {
        const content = readFileSync(join(sourceDirectory, file), 'utf8');
        const errors = new Map<string, string>();
        for (const [, errorClass, , message] of content.matchAll(this.ERROR_PATTERN)) {
          errors.set(`${errorClass}: ${message.replace(/\s+/g, ' ')}`, errorClass);
        }
        if (errors.size === 0) {
          continue;
        }
        chunks.push({
          address: `error:@quadnix/${name}/src/${file}`,
          content:
            `Errors \`@quadnix/${name}\` throws in \`src/${file}\`. A \`\${...}\` stands for a value named at run ` +
            `time.\n\n${[...errors.keys()].map((line) => `- ${line}`).join('\n')}`,
          keywords: [],
          names: [...new Set(errors.values())],
          source: 'error',
          summary: `Errors thrown in src/${file}.`,
          title: `Error messages of @quadnix/${name}`,
        });
      }
    }
    return chunks;
  }
}
