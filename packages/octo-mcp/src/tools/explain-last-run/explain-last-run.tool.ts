import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { type IOctoTool, TOOL_INPUTS, type ToolInput, type ToolOutput } from '../octo-tool.interface.js';

const INPUT = {
  chunk: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
      'One chunk of the Terraform log, from 1, alone. Without it, the summary and the chunk most likely to hold ' +
        'the error.',
    ),
  projectDirectory: TOOL_INPUTS.projectDirectory,
};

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
    .describe('Absent when no command ran yet, or when a chunk was asked for.'),
  lock: z.string().optional().describe('Absent when a chunk was asked for.'),
  terraformLog: z
    .object({ chunk: z.number(), chunkCount: z.number(), text: z.string() })
    .optional()
    .describe('Absent when the command ran no Terraform.'),
};

/**
 * `explain_last_run`: how the project's newest command ended, read from its journal, with its Terraform log
 * one chunk at a time.
 */
export class ExplainLastRunTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "How the project's newest octo command ended: its errors, the step octo names next, the chunk of the " +
    'Terraform log most likely to hold the error, and, for remote state, who holds the lock. With `chunk`, ' +
    'that chunk of the Terraform log alone.';

  readonly inputSchema = INPUT;

  readonly name = 'explain_last_run';

  readonly outputSchema = OUTPUT;

  async handle({ chunk, projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }
    const summary = await JournalUtility.readLastCommand(stateProvider.statePath);

    // Answer with the one chunk asked for.
    if (chunk !== undefined) {
      const chunkCount = summary?.terraformLogChunks.length ?? 0;
      if (chunk > chunkCount) {
        return AnswerUtility.failure(`No chunk ${chunk}! The last command's Terraform log has ${chunkCount}.`);
      }
      const text = summary!.terraformLogChunks[chunk - 1];
      const output: ToolOutput<typeof OUTPUT> = { terraformLog: { chunk, chunkCount, text } };
      return AnswerUtility.success(`Terraform log, chunk ${chunk} of ${chunkCount}:\n\n${text}`, output);
    }

    // Summarize the newest command.
    const lines: string[] = [];
    const output: ToolOutput<typeof OUTPUT> = {};
    if (!summary) {
      lines.push(`No octo command has run in this project yet: "${stateProvider.statePath}" holds no journal.`);
    } else {
      const { terraformLogChunks, terraformLogProbableChunk, ...lastCommand } = summary;
      output.lastCommand = lastCommand;
      lines.push(
        `Last command: octo ${summary.command} (${summary.commandId}), octo ${summary.octoVersion ?? 'unknown'}, ` +
          `started ${AnswerUtility.formatInstant(summary.startedAt)}, ${summary.outcome}.`,
      );
      lines.push(...summary.errors.map((error) => `Error: ${error}`));
      if (summary.nextStep) {
        lines.push(`Octo names the next step: ${summary.nextStep}`);
      }

      // Show the chunk of the Terraform log most likely to hold the error.
      if (terraformLogProbableChunk) {
        const text = terraformLogChunks[terraformLogProbableChunk - 1];
        output.terraformLog = { chunk: terraformLogProbableChunk, chunkCount: terraformLogChunks.length, text };
        lines.push(
          `Terraform log, chunk ${terraformLogProbableChunk} of ${terraformLogChunks.length}, the one most likely ` +
            'to hold the error. Call again with `chunk` for any other.',
          text,
        );
      }
    }

    // Name the lock holder of a remote state.
    output.lock = await BackendUtility.describeLock(stateProvider);
    lines.push(output.lock);
    return AnswerUtility.success(lines.join('\n'), output);
  }
}
