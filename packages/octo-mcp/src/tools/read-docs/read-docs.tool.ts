import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = {
  address: z
    .string()
    .describe(
      'An address `search_docs` answered with, or a docs-site link a page holds: "/docs/techniques/schema", ' +
        '"/sdk/octo/class/AppLockError".',
    ),
  whole: z.boolean().optional().describe('Also answer with every section under the address, not only their titles.'),
};

const OUTPUT = {
  address: z.string(),
  children: z.array(z.object({ address: z.string(), title: z.string() })),
  content: z.string(),
  title: z.string(),
};

/**
 * `read_docs`: one chunk of octo's docs, with the sections under it.
 */
export class ReadDocsTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "One chunk of this version of octo's docs, by address: a page's section, or a declaration or input of the API " +
    'reference. A page or a declaration also lists the sections under it; `whole` answers with them too.';

  readonly inputSchema = INPUT;

  readonly name = 'read_docs';

  readonly outputSchema = OUTPUT;

  constructor(private readonly context: OctoToolContext) {}

  async handle({ address, whole }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const { children, chunk } = this.context.knowledge.read(address.replace(/^https?:\/\/[^/]+/, ''));
    if (!chunk && children.length === 0) {
      return AnswerUtility.failure(`No docs at "${address}"! Find an address with \`search_docs\`.`);
    }

    const title = chunk?.title ?? children[0].title.split(' › ')[0];
    const blocks = [`# ${title}`, `(${address})`];
    if (chunk) {
      blocks.push(chunk.content);
    }
    if (whole) {
      blocks.push(...children.map((child) => `<!-- ${child.address} -->\n${child.content}`));
    } else if (children.length > 0) {
      blocks.push(`Under it:\n\n${children.map((child) => `- ${child.address} — ${child.title}`).join('\n')}`);
    }

    const content = blocks.join('\n\n');
    return AnswerUtility.success(content, {
      address,
      children: children.map((child) => ({ address: child.address, title: child.title })),
      content,
      title,
    });
  }
}
