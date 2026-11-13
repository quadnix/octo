import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = { file: z.string().optional() };

const OUTPUT = {
  content: z.string(),
  file: z.string().describe('The file answered, `index.md` for the index.'),
};

/**
 * `read_docs`: the index of the docs the server ships, or one file of them.
 */
export class ReadDocsTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "Without `file`, the index of octo's docs: its pages, changelog included, errors and commands. With " +
    '`file`, one of them, named as the index names it, such as "pages/docs/using-octo/troubleshooting.mdx".';

  readonly inputSchema = INPUT;

  readonly name = 'read_docs';

  readonly outputSchema = OUTPUT;

  constructor(private readonly context: OctoToolContext) {}

  async handle({ file }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const path = resolve(this.context.docsDirectory, file ?? 'index.md');
    if (relative(this.context.docsDirectory, path).startsWith('..') || !existsSync(path)) {
      return AnswerUtility.failure(`No such file "${file}"! Name a file as the index names it.`);
    }

    const content = await readFile(path, 'utf8');
    const answer = file ? content : `# Octo ${this.context.version}\n\n${content}`;
    return AnswerUtility.success(answer, { content: answer, file: file ?? 'index.md' });
  }
}
