import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { ProjectKnowledgeUtility } from '../../knowledge/project-knowledge/project-knowledge.utility.js';
import { AddressUtility } from '../../utilities/address/address.utility.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { ProjectUtility } from '../../utilities/project/project.utility.js';
import { ProvenanceUtility } from '../../utilities/provenance/provenance.utility.js';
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

/**
 * `read`: one whole entry of octo's docs or of a project, with the entries under it.
 */
export class ReadTool implements IOctoTool<typeof INPUT> {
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
      return AnswerUtility.success(knowledge.map);
    }

    // Drop a docs-site link's origin, and name the newest command by its id.
    const linked = address.replace(/^https?:\/\/[^/]+/, '');
    const target =
      projectDirectory && linked === 'run:last' ? await this.readLastCommandAddress(projectDirectory) : linked;
    if (!target) {
      return AnswerUtility.failure(`No octo command has run in "${projectDirectory}" yet!`);
    }

    // Read a docs-site link to a heading as its page, unless an entry lives at the heading.
    const { base } = AddressUtility.parse(target);
    let resolvedAddress = target;
    let { children, chunk } = knowledge.read(target);
    if (!chunk) {
      const page = knowledge.read(base);
      if (page.chunk) {
        resolvedAddress = base;
        ({ children, chunk } = page);
      }
    }
    if (!chunk && children.length === 0) {
      return AnswerUtility.failure(`Nothing at "${address}"! Find an address with \`search\`.`);
    }

    const title = chunk?.title ?? resolvedAddress;
    const provenance = ProvenanceUtility.of(resolvedAddress);
    const blocks = [`# ${title}`, `(${resolvedAddress})${provenance ? ` (${provenance})` : ''}`];
    if (chunk) {
      blocks.push(chunk.content);
    }

    // Answer in full what a command must show always; list the rest.
    const inFull = children.filter((child) => child.inFull);
    const listed = children.filter((child) => !child.inFull);
    blocks.push(...inFull.map((child) => `<!-- ${child.address} -->\n${child.content}`));
    if (listed.length > 0) {
      const lines = listed.map((child) => {
        const childProvenance = ProvenanceUtility.of(child.address);
        return `- ${child.address} — ${child.title}${childProvenance ? ` (${childProvenance})` : ''}`;
      });
      blocks.push(`Under it:\n\n${lines.join('\n')}`);
    }

    return AnswerUtility.success(blocks.join('\n\n'));
  }

  /**
   * The address of the newest command the project ran, or `undefined` when none has.
   */
  private async readLastCommandAddress(projectDirectory: string): Promise<string | undefined> {
    const stateProvider = (await ProjectUtility.readStateProvider(projectDirectory))!;
    if (stateProvider.type === 'TestStateProvider') {
      return undefined;
    }

    const lastCommand = await JournalUtility.readLastCommand(stateProvider.statePath);
    return lastCommand && `run:${lastCommand.commandId}`;
  }
}
