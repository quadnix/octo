import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, type OctoToolContext, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

const INPUT = { projectDirectory: TOOL_INPUTS.projectDirectory };

const OUTPUT = {
  collections: z.array(z.object({ entries: z.number(), name: z.string() })),
  read: z.array(z.string()),
  unread: z.array(z.string()),
};

/**
 * `index_modules`: reads a project's own modules and its octo libraries into its index, for `search` and `read`.
 */
export class IndexModulesTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  };

  readonly description =
    "Indexes the project's own modules, from its src/index.ts, and every installed library depending on " +
    '@quadnix/octo, from their JSDoc, for `search` and `read` with `projectDirectory`; again when the project map ' +
    'says a source changed.';

  readonly inputSchema = INPUT;

  readonly name = 'index_modules';

  readonly outputSchema = OUTPUT;

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle({ projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    if (!ProjectUtility.findDefinitionFile(projectDirectory)) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }

    const { collections, read, unread } = await this.context.modules.index(projectDirectory);
    const lines = [
      `Read: ${read.join(', ') || 'nothing'}.`,
      ...unread.map((line) => `Not read: ${line}.`),
      ...collections.map(({ entries, name }) => `- ${name}, ${entries} ${entries === 1 ? 'entry' : 'entries'}`),
    ];
    return AnswerUtility.success(lines.join('\n'), { collections, read, unread });
  }
}
