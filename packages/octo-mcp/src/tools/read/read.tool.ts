import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectKnowledge } from '../../knowledge/project-knowledge.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = {
  address: z
    .string()
    .describe(
      '"map", an address the map or `search` gave, or a docs-site link a page holds: "/docs/techniques/schema", ' +
        '"/sdk/octo/class/AppLockError", "run:1767225600000-0a1b2c3d". "run:last" is the newest command.',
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
  /**
   * What reading a command always answers in full: each error Terraform printed for a module, each folder its
   * validate could not plan, its validate report, and each data loss the report lists.
   */
  static readonly IN_FULL_ADDRESS_PATTERN = /^run:[^#]+#(.+-error-\d+|failure-\d+|report|data-loss-\d+)$/;

  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  };

  readonly description =
    '`map` is every page and module of the docs with what it covers, or with `projectDirectory` every module of ' +
    'the project with its intent and its newest commits and commands: read it first and pick from it. Otherwise ' +
    "one chunk, by the address the map or `search` gave: a page's section, a declaration or input of the SDK reference, or, " +
    'with `projectDirectory`, a command the project ran, its Terraform output for one module, or a node of a ' +
    "commit's model graph. A page, a declaration, a command or a commit also lists the chunks under it; " +
    "`whole` answers with them too. A command answers with every error it recorded in full, Terraform's by " +
    'module, and its validate report with every data loss; `run:last` is the newest, so read it first after a ' +
    'command.';

  readonly inputSchema = INPUT;

  readonly name = 'read';

  readonly outputSchema = OUTPUT;

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle({ address, projectDirectory, whole }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const knowledge = projectDirectory ? await ProjectKnowledge.readIndex(projectDirectory) : this.context.knowledge;
    if (!knowledge) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }
    if (address === 'map') {
      const title = projectDirectory ? "The project's state" : "Octo's docs";
      return AnswerUtility.success(knowledge.map, { address, children: [], content: knowledge.map, title });
    }

    // Name the newest command by its id.
    let resolvedAddress = address.replace(/^https?:\/\/[^/]+/, '');
    if (projectDirectory && resolvedAddress === 'run:last') {
      const stateProvider = (await ProjectUtility.readStateProvider(projectDirectory))!;
      const lastCommand = await JournalUtility.readLastCommand(stateProvider.statePath);
      if (!lastCommand) {
        return AnswerUtility.failure(`No octo command has run in "${projectDirectory}" yet!`);
      }
      resolvedAddress = `run:${lastCommand.commandId}`;
    }

    const { children, chunk } = knowledge.read(resolvedAddress);
    if (!chunk && children.length === 0) {
      return AnswerUtility.failure(`Nothing at "${address}"! Find an address with \`search\`.`);
    }

    const title = chunk?.title ?? children[0].title.split(' › ')[0];
    const blocks = [`# ${title}`, `(${resolvedAddress})`];
    if (chunk) {
      blocks.push(chunk.content);
    }

    // Answer each child in full when asked, and what a command must show always; list the rest.
    const inFull = children.filter((child) => whole || ReadTool.IN_FULL_ADDRESS_PATTERN.test(child.address));
    const listed = children.filter((child) => !inFull.includes(child));
    blocks.push(...inFull.map((child) => `<!-- ${child.address} -->\n${child.content}`));
    if (listed.length > 0) {
      blocks.push(`Under it:\n\n${listed.map((child) => `- ${child.address} — ${child.title}`).join('\n')}`);
    }

    const content = blocks.join('\n\n');
    return AnswerUtility.success(content, {
      address: resolvedAddress,
      children: children.map((child) => ({ address: child.address, title: child.title })),
      content,
      title,
    });
  }
}
