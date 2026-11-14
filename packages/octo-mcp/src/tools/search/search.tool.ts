import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectKnowledge } from '../../knowledge/project-knowledge.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = {
  limit: z.number().int().min(1).max(25).optional().describe('How many hits to answer with, 8 unless given.'),
  projectDirectory: z
    .string()
    .optional()
    .describe("Search this project's runs and committed model graphs instead of octo's docs."),
  query: z
    .string()
    .describe('What you need to know, in words or exact names: "translate an old schema", "AppLockError", "--lockId".'),
};

const OUTPUT = {
  hits: z.array(
    z.object({
      address: z.string(),
      source: z.enum(['error', 'graph', 'module', 'page', 'run', 'sdk']),
      summary: z.string(),
      title: z.string(),
    }),
  ),
};

/**
 * `search`: the chunks of octo's docs, or of a project's runs and model graphs, most relevant to a query.
 */
export class SearchTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "Searches the docs of this version of octo: the site's pages by section, the API reference by declaration " +
    'and input, every module with its limits, costs and what it replaces, and every error message. With ' +
    '`projectDirectory`, searches that project instead: each command it ran, the Terraform output of each by ' +
    "module with every error on its own, and the model graph of each commit with each module's intent. " +
    'Answers with addresses, best first, each with its title and first sentence; read what a task needs with ' +
    '`read`.';

  readonly inputSchema = INPUT;

  readonly name = 'search';

  readonly outputSchema = OUTPUT;

  constructor(private readonly context: OctoToolContext) {}

  async handle({ limit, projectDirectory, query }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const knowledge = projectDirectory ? await ProjectKnowledge.readIndex(projectDirectory) : this.context.knowledge;
    if (!knowledge) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }

    const hits = knowledge.search(query, limit ?? 8);
    if (hits.length === 0) {
      return AnswerUtility.success(
        `Nothing ${projectDirectory ? 'in the project' : 'in the docs'} matches "${query}".`,
        {
          hits,
        },
      );
    }

    const lines = hits.map(({ address, summary, title }) => `- ${address} — ${title}${summary ? `: ${summary}` : ''}`);
    return AnswerUtility.success(lines.join('\n'), { hits });
  }
}
