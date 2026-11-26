import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { KnowledgeIndexService } from '../../knowledge/knowledge-index/knowledge-index.service.js';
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
 * What an address read: the address it was read at, the entry there if any, and the entries under it.
 */
type ReadEntry = ReturnType<KnowledgeIndexService['read']> & { address: string };

/**
 * `read`: one whole entry of octo's docs or of a project, with the entries under it. Its result's `_meta.address` is
 * the address it resolved.
 */
export class ReadTool implements IOctoTool<typeof INPUT> {
  readonly annotations = {
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: true,
  };

  readonly description =
    "Use before answering any question about octo or a project's infrastructure. `map` lists the collections of the " +
    'docs, each with its divisions and entry counts, or with `projectDirectory` ' +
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
  async handle(input: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    try {
      return await this.answer(input);
    } catch (error) {
      if (error instanceof RemoteArchiveError) {
        return AnswerUtility.failure(error.message);
      }
      throw error;
    }
  }

  /**
   * The entry the address names, or why none is read.
   *
   * @throws {@link RemoteArchiveError} When remote state must be read from the backend and cannot be.
   */
  private async answer({ address, projectDirectory }: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const knowledge = projectDirectory
      ? await ProjectKnowledgeUtility.readIndex(projectDirectory, this.context.modules, { address })
      : this.context.knowledge;
    if (!knowledge) {
      return AnswerUtility.failure(`No octo.yaml in "${projectDirectory}"!`);
    }
    if (address === 'map') {
      return AnswerUtility.success(knowledge.map, { address: 'map' });
    }

    // Drop a docs-site link's origin, and name the newest command by its id.
    const linked = address.replace(/^https?:\/\/[^/]+/, '');
    const target =
      projectDirectory && linked === 'run:last' ? await this.readLastCommandAddress(projectDirectory) : linked;
    if (!target) {
      return AnswerUtility.failure(`No octo command has run in "${projectDirectory}" yet!`);
    }

    const entry = this.resolve(knowledge, target);
    if (!entry) {
      return AnswerUtility.failure(`Nothing at "${address}"! Find an address with \`search\`.`);
    }

    return AnswerUtility.success(this.render(entry, knowledge.sameDivision(entry.address)), {
      address: entry.address,
    });
  }

  /**
   * One line per entry: its address and title.
   */
  private list(entries: ReadEntry['children']): string {
    return entries.map(({ address, title }) => `- ${address} — ${title}`).join('\n');
  }

  /**
   * The address of the newest command the project ran, or `undefined` when none has.
   */
  private async readLastCommandAddress(projectDirectory: string): Promise<string | undefined> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider || stateProvider.type === 'TestStateProvider') {
      return undefined;
    }

    const lastCommand = await JournalUtility.readLastCommand(stateProvider.statePath);
    return lastCommand && `run:${lastCommand.commandId}`;
  }

  /**
   * An entry as its title, address and provenance, its content, then what is under it: in full what a command must
   * always show, and the rest as a list, then the other entries of its division.
   */
  private render({ address, children, chunk }: ReadEntry, sameDivision: ReadEntry['children']): string {
    const provenance = ProvenanceUtility.of(address);
    const blocks = [`# ${chunk?.title ?? address}`, `(${address})${provenance ? ` (${provenance})` : ''}`];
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
    if (sameDivision.length > 0) {
      blocks.push(`Same subject, read each that bears on the request:\n\n${this.list(sameDivision)}`);
    }
    return blocks.join('\n\n');
  }

  /**
   * The entry at `target` and the entries under it, or `undefined` when there is none. A docs-site link to a heading
   * is read as its page, unless an entry lives at the heading.
   */
  private resolve(knowledge: KnowledgeIndexService, target: string): ReadEntry | undefined {
    const entry = knowledge.read(target);
    if (entry.chunk) {
      return { address: target, ...entry };
    }

    const { base } = AddressUtility.parse(target);
    const page = knowledge.read(base);
    if (page.chunk) {
      return { address: base, ...page };
    }
    return entry.children.length > 0 ? { address: target, ...entry } : undefined;
  }
}
