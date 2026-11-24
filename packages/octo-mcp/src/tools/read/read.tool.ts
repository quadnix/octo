import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectKnowledgeUtility } from '../../knowledge/project-knowledge/project-knowledge.utility.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { RemoteArchiveError } from '../../utilities/remote-archive/remote-archive.error.js';
import type { IOctoTool, OctoToolContext, ToolInput } from '../octo-tool.interface.js';

const INPUT = {
  address: z
    .string()
    .describe(
      '"map", an address `search` gave, or a docs-site link a page holds: "/docs/techniques/schema", ' +
        '"/sdk/octo/class/AppLockError", "run:1767225600000-0a1b2c3d", "archive:1767225600000-0a1b2c3d". ' +
        '"run:last" is the newest command.',
    ),
  projectDirectory: z
    .string()
    .optional()
    .describe('The project a `run:`, `graph:`, `archive:`, `rule:`, `project:` or `package:` address belongs to.'),
};

const OUTPUT = {
  address: z.string(),
  children: z.array(z.object({ address: z.string(), title: z.string() })),
  content: z.string(),
  title: z.string(),
};

/**
 * `read`: one whole entry of octo's docs or of a project, with the entries under it.
 */
export class ReadTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  /**
   * What reading a command always answers in full: its validate report, which holds every data loss and every folder
   * it could not plan.
   */
  static readonly IN_FULL_ADDRESS_PATTERN = /^run:[^#]+#report$/;

  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  };

  readonly description =
    '`map` lists the collections of the docs, each with its divisions and entry counts, or with `projectDirectory` ' +
    "the modules and nodes of the project's current state, the run in progress, the current and previous " +
    'archives with their commands, its rules, and when its code was indexed. Otherwise one whole ' +
    'entry by the address `search` gave: a page, a declaration with its members, or, with `projectDirectory`, a ' +
    'command the project ran, an archive, a node of an ' +
    "archive's model graph, a rule as written, or a declaration of the project's code or of a library; an older " +
    'archive is read by its address. A docs-site link with `#anchor` reads its page. A command answers with every ' +
    'event it recorded and its validate report with every data loss, and lists the rest under it; ' +
    '`run:last` is the newest.';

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
  async handle({ address, projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    let knowledge: Awaited<ReturnType<typeof ProjectKnowledgeUtility.readIndex>>;
    try {
      knowledge = projectDirectory
        ? await ProjectKnowledgeUtility.readIndex(projectDirectory, this.context.modules, { address })
        : this.context.knowledge;
    } catch (error) {
      if (error instanceof RemoteArchiveError) {
        return AnswerUtility.failure(error.message);
      }
      throw error;
    }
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
      const lastCommand =
        stateProvider.type === 'TestStateProvider'
          ? undefined
          : await JournalUtility.readLastCommand(stateProvider.statePath);
      if (!lastCommand) {
        return AnswerUtility.failure(`No octo command has run in "${projectDirectory}" yet!`);
      }
      resolvedAddress = `run:${lastCommand.commandId}`;
    }

    // Read a docs-site link to a heading as its page, unless an entry lives at the heading.
    if (!knowledge.read(resolvedAddress).chunk && knowledge.read(resolvedAddress.split('#')[0]).chunk) {
      resolvedAddress = resolvedAddress.split('#')[0];
    }

    const { children, chunk } = knowledge.read(resolvedAddress);
    if (!chunk && children.length === 0) {
      return AnswerUtility.failure(`Nothing at "${address}"! Find an address with \`search\`.`);
    }

    const title = chunk?.title ?? resolvedAddress;
    const blocks = [`# ${title}`, `(${resolvedAddress})`];
    if (chunk) {
      blocks.push(chunk.content);
    }

    // Answer in full what a command must show always; list the rest.
    const inFull = children.filter((child) => ReadTool.IN_FULL_ADDRESS_PATTERN.test(child.address));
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
