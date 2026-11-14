import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectKnowledge } from '../../knowledge/project-knowledge.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = {
  address: z
    .string()
    .describe(
      'An address `search` answered with, or a docs-site link a page holds: "/docs/techniques/schema", ' +
        '"/sdk/octo/class/AppLockError", "run:1767225600000-0a1b2c3d".',
    ),
  projectDirectory: z.string().optional().describe('The project a `run:` or `graph:` address belongs to.'),
  whole: z.boolean().optional().describe('Also answer with every section under the address, not only their titles.'),
};

const OUTPUT = {
  address: z.string(),
  children: z.array(z.object({ address: z.string(), title: z.string() })),
  content: z.string(),
  title: z.string(),
};

/**
 * `read`: one chunk of octo's docs or of a project, with the chunks under it.
 */
export class ReadTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    "One chunk, by the address `search` gave: a page's section, a declaration or input of the API reference, or, " +
    'with `projectDirectory`, a command the project ran, its Terraform output for one module, or a node of a ' +
    "commit's model graph. A page, a declaration, a command or a commit also lists the chunks under it; " +
    '`whole` answers with them too.';

  readonly inputSchema = INPUT;

  readonly name = 'read';

  readonly outputSchema = OUTPUT;

  constructor(private readonly context: OctoToolContext) {}

  async handle({ address, projectDirectory, whole }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const knowledge = projectDirectory ? await ProjectKnowledge.readIndex(projectDirectory) : this.context.knowledge;
    if (!knowledge) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }

    const { children, chunk } = knowledge.read(address.replace(/^https?:\/\/[^/]+/, ''));
    if (!chunk && children.length === 0) {
      return AnswerUtility.failure(`Nothing at "${address}"! Find an address with \`search\`.`);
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
