import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgeFile } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';

/**
 * The docs octo-mcp's build wrote, `dist/docs/knowledge.json`, for the checks that read what ships.
 */
export class ShippedKnowledgeUtility {
  static readonly PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'docs', 'knowledge.json');

  /**
   * The file as the build wrote it.
   *
   * @throws When octo-mcp is not built.
   */
  static read(): KnowledgeFile {
    if (!existsSync(this.PATH)) {
      throw new Error('octo-mcp is not built! Run `pnpm run build` first.');
    }
    return JSON.parse(readFileSync(this.PATH, 'utf8')) as KnowledgeFile;
  }
}
