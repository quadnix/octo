import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectKnowledgeUtility } from '../../knowledge/project-knowledge/project-knowledge.utility.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { ProvenanceUtility } from '../../utilities/provenance/provenance.utility.js';
import { RemoteArchiveError } from '../../utilities/remote-archive/remote-archive.error.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = {
  collection: z.string().describe('A collection the map names: "Guides", "Modules", "Errors", "Changelog".'),
  projectDirectory: z
    .string()
    .optional()
    .describe(
      "Look up this project's collections instead of octo's docs: the runs and model graphs of the run in progress " +
        'and the current and previous archives, every archive on disk (on remote state, the newest sealed states the ' +
        'backend holds), the rules of its rules file, and the modules ' +
        'and libraries `index_modules` indexed, in collections named `Project …`.',
    ),
  words: z
    .string()
    .optional()
    .describe('Exact words an entry must all hold: "AwsS3StorageServiceModule", "0.2.4", "state providers".'),
};

/**
 * `search`: the entries of one collection of octo's docs or of a project, all of them or those holding exact words.
 * Entries of a division are listed together beneath a heading naming it; undivided entries have none. Its result's
 * `_meta.addresses` lists them in the order shown. A collection that does not exist is refused with the collections
 * there are, and, for a project whose code is not read in this server's life, with the call that reads it.
 */
export class SearchTool implements IOctoTool<typeof INPUT> {
  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  };

  readonly description =
    "Use before answering any question about octo or a project's infrastructure. Lists the entries of one collection " +
    'the map names, by division: each as its address, title and summary. With `words`, only the entries holding ' +
    'every word whole, in any case, in their title, summary, division or names. With `projectDirectory`, looks up ' +
    'that project instead. `read` an entry by its address.';

  readonly inputSchema = INPUT;

  readonly name = 'search';

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle({ collection, projectDirectory, words }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    let knowledge: Awaited<ReturnType<typeof ProjectKnowledgeUtility.readIndex>>;
    try {
      knowledge = projectDirectory
        ? await ProjectKnowledgeUtility.readIndex(projectDirectory, this.context.modules, { collection })
        : this.context.knowledge;
    } catch (error) {
      if (error instanceof RemoteArchiveError) {
        return AnswerUtility.failure(error.message);
      }
      throw error;
    }
    if (!knowledge) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }

    // Look the collection up, saying when the project's code, holding collections of its own, is not read yet.
    const found = knowledge.lookup(collection, words);
    if (!found) {
      const names = knowledge.collections.map(({ name }) => `"${name}"`).join(', ');
      const unread =
        projectDirectory && !this.context.modules.isIndexed(projectDirectory)
          ? " The project's code is not read yet; `index_modules` reads it, and changes nothing."
          : '';
      return AnswerUtility.failure(`No collection "${collection}"! The collections are: ${names || 'none'}.${unread}`);
    }
    if (found.length === 0) {
      return AnswerUtility.success(`None in "${collection}" matches "${words}".`, { addresses: [] });
    }

    // Group the entries under their division, in the order the divisions first appear.
    const ordered: typeof found = [];
    const lines: string[] = [];
    const divisions = [...new Set(found.map(({ division }) => division))];
    for (const division of divisions) {
      const entries = found.filter((entry) => entry.division === division);
      if (lines.length > 0) {
        lines.push('');
      }
      if (division) {
        lines.push(`### ${division}`);
      }
      for (const { address, summary, title } of entries) {
        const provenance = ProvenanceUtility.of(address);
        lines.push(`- ${address} — ${title}${provenance ? ` (${provenance})` : ''}${summary ? `: ${summary}` : ''}`);
      }
      ordered.push(...entries);
    }
    const note = knowledge.note(collection);
    return AnswerUtility.success([...lines, ...(note ? ['', note] : [])].join('\n'), {
      addresses: ordered.map(({ address }) => address),
    });
  }
}
