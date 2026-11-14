import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = {
  limit: z.number().int().min(1).max(25).optional().describe('How many hits to answer with, 8 unless given.'),
  query: z
    .string()
    .describe('What you need to know, in words or exact names: "translate an old schema", "AppLockError", "--lockId".'),
};

const OUTPUT = {
  hits: z.array(
    z.object({
      address: z.string(),
      source: z.enum(['error', 'module', 'page', 'sdk']),
      summary: z.string(),
      title: z.string(),
    }),
  ),
};

/**
 * `search_docs`: the sections of octo's docs, `/sdk` declarations and error lists most relevant to a query.
 */
export class SearchDocsTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "Searches the docs of this version of octo: the site's pages by section, the API reference by declaration " +
    'and input, and every error message by the file that throws it. Answers with addresses, best first, each ' +
    'with its title and first sentence; read the ones a task needs with `read_docs`.';

  readonly inputSchema = INPUT;

  readonly name = 'search_docs';

  readonly outputSchema = OUTPUT;

  constructor(private readonly context: OctoToolContext) {}

  async handle({ limit, query }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const hits = this.context.knowledge.search(query, limit ?? 8);
    if (hits.length === 0) {
      return AnswerUtility.success(`Nothing in the docs matches "${query}".`, { hits });
    }

    const lines = hits.map(({ address, summary, title }) => `- ${address} — ${title}${summary ? `: ${summary}` : ''}`);
    return AnswerUtility.success(lines.join('\n'), { hits });
  }
}
