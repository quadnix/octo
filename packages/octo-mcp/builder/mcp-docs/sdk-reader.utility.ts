import { Application, FileRegistry, type JSONOutput } from 'typedoc';
import { DeclarationReaderUtility } from '../../src/knowledge/declaration-reader/declaration-reader.utility.js';
import type { KnowledgeChunk } from '../../src/knowledge/knowledge-index/knowledge-index.type.js';
import type { McpSourceFile } from '../mcp-source.type.js';

/**
 * Reads the SDK reference the `/sdk` site renders from JSDoc, one chunk per declaration.
 */
export class SdkReaderUtility {
  /**
   * One chunk per declaration the `/sdk` site serves, at its permalink, with its members inside it, in the collection
   * its `@group` area names and the division the rest of the group names, by collection, division and address. A re-export is its
   * declaration's, so it has none of its own. It refuses a declaration without an address or a `@group`, and a module
   * without a description.
   */
  static async read(sdk: McpSourceFile['sdk']): Promise<KnowledgeChunk[]> {
    // Revive the project the site's TypeDoc run wrote, keeping each declaration's permalink by its entry point and
    // name, since reviving gives every reflection a new id.
    const app = await Application.bootstrap({ logLevel: 'Error' });
    const projectJson = sdk.project as JSONOutput.ProjectReflection;
    const permalinks = new Map<string, string>();
    for (const entry of projectJson.children ?? []) {
      for (const declaration of entry.children ?? []) {
        const permalink = sdk.permalinks[declaration.id];
        if (permalink) {
          permalinks.set(`${entry.name}/${declaration.name}`, permalink);
        }
      }
    }
    const project = app.deserializer.reviveProject('octo', projectJson, {
      projectRoot: '/',
      registry: new FileRegistry(),
    });

    // Chunk each declaration at its permalink, refusing a module without a description.
    const chunks: KnowledgeChunk[] = [];
    for (const entry of project.children ?? []) {
      for (const declaration of DeclarationReaderUtility.declarationsOf(entry)) {
        const address = permalinks.get(`${entry.name}/${declaration.name}`);
        if (!address) {
          throw new Error(`"${declaration.name}" has no address on the /sdk site!`);
        }
        const chunk = DeclarationReaderUtility.chunk(declaration, address);
        if (chunk.collection === 'Modules' && declaration.name.endsWith('Module') && !chunk.summary) {
          throw new Error(`Module "${declaration.name}" has no description!`);
        }
        chunks.push(chunk);
      }
    }
    return chunks.sort(
      (a, b) =>
        a.collection.localeCompare(b.collection) ||
        (a.division ?? '').localeCompare(b.division ?? '') ||
        a.address.localeCompare(b.address),
    );
  }
}
