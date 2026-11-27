import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, type OctoToolContext, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

const INPUT = { projectDirectory: TOOL_INPUTS.projectDirectory };

/**
 * `index_modules`: reads a project's own modules and its octo libraries into the server's memory, for `search` and
 * `read`, changing nothing in the project.
 */
export class IndexModulesTool implements IOctoTool<typeof INPUT> {
  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  };

  readonly description =
    "Reads the project's own modules, from its src/index.ts, and every direct dependency depending on " +
    '@quadnix/octo, from their JSDoc, for `search` and `read` with `projectDirectory`. Changes nothing in the project.';

  readonly inputSchema = INPUT;

  readonly name = 'index_modules';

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
      ...collections.map(({ entries, name }) => `- ${name}, ${AnswerUtility.count(entries, 'entry', 'entries')}`),
    ];
    return AnswerUtility.success(lines.join('\n'));
  }
}
