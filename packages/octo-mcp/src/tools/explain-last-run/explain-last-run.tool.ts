import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, TOOL_INPUTS, type ToolInput, type ToolOutput } from '../octo-tool.interface.js';

const INPUT = { projectDirectory: TOOL_INPUTS.projectDirectory };

const OUTPUT = {
  lastCommand: z
    .object({
      command: z.string(),
      commandId: z.string(),
      errors: z.array(z.string()),
      nextStep: z.string().optional(),
      octoVersion: z.string().optional(),
      outcome: z.enum(['failed', 'running or killed', 'succeeded']),
      startedAt: z.number(),
      terraformErrors: z.array(z.string()),
    })
    .optional()
    .describe('Absent when no command ran yet.'),
  lock: z.string(),
};

/**
 * `explain_last_run`: how the project's newest command ended, read from its journal.
 */
export class ExplainLastRunTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "How the project's newest octo command ended: its errors, the step octo names next, what Terraform " +
    'wrote to stderr, and, for remote state, who holds the lock.';

  readonly inputSchema = INPUT;

  readonly name = 'explain_last_run';

  readonly outputSchema = OUTPUT;

  async handle({ projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }

    // Read the newest journal.
    const summary = await JournalUtility.readLastCommand(stateProvider.statePath);
    const lines: string[] = [];
    if (!summary) {
      lines.push(`No octo command has run in this project yet: "${stateProvider.statePath}" holds no journal.`);
    } else {
      lines.push(
        `Last command: octo ${summary.command} (${summary.commandId}), octo ${summary.octoVersion ?? 'unknown'}, ` +
          `started ${AnswerUtility.formatInstant(summary.startedAt)}, ${summary.outcome}.`,
      );
      lines.push(...summary.errors.map((error) => `Error: ${error}`));
      if (summary.nextStep) {
        lines.push(`Octo names the next step: ${summary.nextStep}`);
      }
      if (summary.terraformErrors.length > 0) {
        lines.push('Terraform and Terragrunt wrote this to stderr last:', ...summary.terraformErrors);
      }
    }

    // Name the lock holder of a remote state.
    const lock = await BackendUtility.describeLock(stateProvider);
    lines.push(lock);

    const output: ToolOutput<typeof OUTPUT> = { lastCommand: summary, lock };
    return AnswerUtility.success(lines.join('\n'), output);
  }
}
