import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectKnowledge } from '../../knowledge/project-knowledge.js';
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
    })
    .optional()
    .describe('Absent when no command ran yet.'),
  lock: z.string(),
  terraformErrors: z
    .array(z.object({ address: z.string(), text: z.string() }))
    .describe('Each error Terraform printed during the command, by module.'),
  terraformOutput: z
    .array(z.object({ address: z.string(), title: z.string() }))
    .describe("The command's Terraform output, one address per module, to `read` with `projectDirectory`."),
};

/**
 * `explain_last_run`: how the project's newest command ended, read from its journal, with every error Terraform
 * printed and where the rest of its output is.
 */
export class ExplainLastRunTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "How the project's newest octo command ended: its errors, the step octo names next, every error Terraform " +
    'printed with the module it came from, the address of its Terraform output for each module, and, for ' +
    'remote state, who holds the lock.';

  readonly inputSchema = INPUT;

  readonly name = 'explain_last_run';

  readonly outputSchema = OUTPUT;

  async handle({ projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }
    const summary = await JournalUtility.readLastCommand(stateProvider.statePath);

    // Summarize the newest command.
    const lines: string[] = [];
    const output: ToolOutput<typeof OUTPUT> = { lock: '', terraformErrors: [], terraformOutput: [] };
    if (!summary) {
      lines.push(`No octo command has run in this project yet: "${stateProvider.statePath}" holds no journal.`);
    } else {
      output.lastCommand = summary;
      lines.push(
        `Last command: octo ${summary.command} (${summary.commandId}), octo ${summary.octoVersion ?? 'unknown'}, ` +
          `started ${AnswerUtility.formatInstant(summary.startedAt)}, ${summary.outcome}.`,
      );
      lines.push(...summary.errors.map((error) => `Error: ${error}`));
      if (summary.nextStep) {
        lines.push(`Octo names the next step: ${summary.nextStep}`);
      }

      // Show every error Terraform printed, and where the rest of its output is.
      const knowledge = (await ProjectKnowledge.readIndex(projectDirectory))!;
      for (const chunk of knowledge.read(`run:${summary.commandId}`).children) {
        if (/-error-\d+$/.test(chunk.address)) {
          output.terraformErrors.push({ address: chunk.address, text: chunk.content });
        } else {
          output.terraformOutput.push({ address: chunk.address, title: chunk.title });
        }
      }
      for (const { address, text } of output.terraformErrors) {
        lines.push(`Terraform, ${address}:`, text);
      }
      if (output.terraformOutput.length > 0) {
        lines.push(
          'Terraform output by module, to `read` with `projectDirectory`: ' +
            output.terraformOutput.map(({ address }) => address).join(', '),
        );
      }
    }

    // Name the lock holder of a remote state.
    output.lock = await BackendUtility.describeLock(stateProvider);
    lines.push(output.lock);
    return AnswerUtility.success(lines.join('\n'), output);
  }
}
