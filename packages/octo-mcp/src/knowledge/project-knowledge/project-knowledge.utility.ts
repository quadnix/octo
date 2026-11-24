import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalStateProvider } from '@quadnix/octo';
import type { ModelSerializedOutput } from '@quadnix/octo/types';
import type { JournalEntry, JournalFile } from '@quadnix/octo-event-listeners/types';
import { EventWordingUtility } from '@quadnix/octo-event-listeners/wording';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { type ProjectStateProvider, ProjectUtility } from '../../utilities/project/project.utility.js';
import { RemoteArchiveUtility } from '../../utilities/remote-archive/remote-archive.utility.js';
import { KnowledgeIndexService } from '../knowledge-index/knowledge-index.service.js';
import type { KnowledgeChunk } from '../knowledge-index/knowledge-index.type.js';
import type { ModuleKnowledgeService } from '../module-knowledge/module-knowledge.service.js';
import { RuleKnowledgeUtility } from '../rule-knowledge/rule-knowledge.utility.js';

/**
 * One archive of a project's state on disk, as its state provider lists it.
 */
type LocalArchive = Awaited<ReturnType<LocalStateProvider['listArchives']>>[number];

/**
 * One archive of a project's state: on disk, or a sealed remote state in the cache.
 */
type Archive = Pick<LocalArchive, 'commitId' | 'directoryPath'>;

/**
 * What a project's index is read for: the address being read, or the collection being looked up.
 */
type IndexRequest = { address?: string; collection?: string };

/**
 * What an archive holds that was read: the chunks of its commands and its graph, and the graph itself.
 */
type ReadArchive = { chunks: KnowledgeChunk[]; graph?: ModelSerializedOutput };

/**
 * What a project's state records, read by archive, cut into chunks to look up: the commands of the run in progress,
 * and of the current and previous archives, each command with its validate report and its Terraform log, each
 * archive's model graph by node; every archive the state provider lists; the project's rules and indexed
 * code; and the map an agent reads first.
 * An older archive is read only when an address names it. On remote state, the backend is asked for its newest
 * sealed states, one call, only when the Archives collection is looked up, and one not on disk is downloaded into the cache only when an
 * address names it. Each chunk presents what octo recorded, worded as
 * `octo-event-listeners` words it where it does, else as the recorded JSON.
 */
export class ProjectKnowledgeUtility {
  /**
   * The index of a project's state, with the archive the request's `address` names read too, of its rules, and of
   * its code as `modules` last indexed it, or `undefined` when the directory holds no definition file.
   *
   * @throws {@link RemoteArchiveError} When remote state must be read from the backend and cannot be.
   */
  static async readIndex(
    projectDirectory: string,
    modules: ModuleKnowledgeService,
    request: IndexRequest = {},
  ): Promise<KnowledgeIndexService | undefined> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return undefined;
    }

    const state = await this.readState(stateProvider, request);
    const rules = RuleKnowledgeUtility.read(projectDirectory);
    const code = await modules.describe(projectDirectory);
    return new KnowledgeIndexService(
      [...state.chunks, ...rules.chunks, ...code.chunks],
      [state.map, '', ...rules.map, '', ...code.map].join('\n'),
      state.notes,
    );
  }

  /**
   * The chunks and the map of a project's state: the run in progress at the top of the state directory, the
   * current and previous archives, and the archive `address` names. Every archive on disk is listed in `Archives`,
   * newest first, in the order its state provider gives; on remote state, looking up `Archives` lists the backend's
   * newest sealed states in its order instead, each saying whether it is on disk, in the cache, or on the backend,
   * and `notes` says when the backend holds older ones.
   *
   * @throws {@link RemoteArchiveError} When remote state must be read from the backend and cannot be.
   */
  static async readState(
    stateProvider: ProjectStateProvider,
    { address, collection }: IndexRequest = {},
  ): Promise<{ chunks: KnowledgeChunk[]; map: string; notes: Record<string, string> }> {
    if (stateProvider.type === 'TestStateProvider') {
      return {
        chunks: [],
        map: "# The project's state\nTestStateProvider keeps state in memory, so none is on disk.",
        notes: {},
      };
    }

    // List the archives, and pick those to read.
    const archives = await new LocalStateProvider(stateProvider.statePath).listArchives();
    const [current, previous] = archives;
    const named = await this.findNamedArchive(stateProvider, archives, address);

    // Read the run in progress, then each archive picked.
    const inProgress = await this.readCommands(stateProvider.statePath);
    const read = new Map<string, ReadArchive>();
    for (const archive of [current, previous, named].filter((entry): entry is Archive => !!entry)) {
      if (!read.has(archive.commitId)) {
        read.set(archive.commitId, await this.readArchive(archive));
      }
    }

    // List every archive, each read one with what it holds.
    const remote =
      collection === 'Archives' && stateProvider.type === 'RemoteStateProvider'
        ? await this.listRemoteArchives(stateProvider, archives)
        : undefined;
    const listed = remote?.listed ?? [
      ...archives.map(({ commitId, takenAt }) => ({ commitId, summary: AnswerUtility.formatInstant(takenAt) })),
      ...(named && !archives.some(({ commitId }) => commitId === named.commitId)
        ? [{ commitId: named.commitId, summary: 'In the cache.' }]
        : []),
    ];
    const archiveChunks = listed.map(({ commitId, summary }): KnowledgeChunk => {
      const held = read.get(commitId);
      return {
        address: `archive:${commitId}`,
        collection: 'Archives',
        content: held ? this.listArchive({ commitId }, held.chunks).join('\n') : summary,
        names: [commitId],
        summary,
        title: commitId,
      };
    });

    const chunks = [...inProgress, ...[...read.values()].flatMap((held) => held.chunks), ...archiveChunks];
    return {
      chunks,
      map: this.writeMap(stateProvider, { current, inProgress, previous }, read),
      notes: remote?.hasOlder
        ? {
            Archives: 'Older sealed states exist beyond these; `read` one by its commit id as `archive:<commitId>`.',
          }
        : {},
    };
  }

  /**
   * One command of the journal: its header, then every event it recorded, as the terminal words it, or as the
   * recorded JSON where nothing words it. Its summary is the type of the last event it recorded.
   */
  private static chunkCommand(journal: JournalFile): KnowledgeChunk {
    const { entries, ...header } = journal;
    const modules = entries.flatMap((entry) => (entry.type === 'ModuleEvent' ? [entry.payload.moduleId] : []));
    const errorClasses = entries.flatMap((entry) =>
      entry.type === 'CommandFailedEvent' || entry.type === 'ModeFailedEvent'
        ? [entry.payload.error.className ?? entry.payload.error.name]
        : [],
    );

    return {
      address: `run:${journal.commandId}`,
      collection: 'Runs',
      content: [JSON.stringify(header), ...entries.flatMap((entry) => this.renderEntry(entry))].join('\n'),
      names: [...new Set([...modules, ...errorClasses])],
      summary: entries.length > 0 ? `Last recorded: ${entries[entries.length - 1].type}.` : 'Recorded no event.',
      title: `${journal.command} ${journal.commandId}`,
    };
  }

  /**
   * One archive's model graph: a chunk holding every module as recorded, and one per model.
   */
  private static chunkModelGraph(commitId: string, graph: ModelSerializedOutput): KnowledgeChunk[] {
    const address = `graph:${commitId}`;
    const title = `Model graph of archive ${commitId}`;
    const chunks: KnowledgeChunk[] = [
      {
        address,
        collection: 'Graphs',
        content: JSON.stringify(graph.modules, null, 2),
        names: Object.keys(graph.modules),
        summary: Object.keys(graph.modules).join(', '),
        title,
      },
    ];

    for (const [context, node] of Object.entries(graph.models)) {
      const { className, moduleId, nodeName } = node;
      chunks.push({
        address: `${address}#${context}`,
        collection: 'Graphs',
        content: JSON.stringify(node, null, 2),
        names: [moduleId, className, context],
        summary: JSON.stringify({ className, moduleId, nodeName }),
        title: `${title} › ${context}`,
      });
    }
    return chunks;
  }

  /**
   * A validate's report: the report as recorded, then a chunk per change it plans, per data loss, per drift, and per
   * folder it could not plan, each as recorded.
   */
  private static chunkValidateReport(journal: JournalFile): KnowledgeChunk[] {
    const entry = journal.entries.find((e) => e.type === 'ValidateModeCompletedEvent');
    if (entry?.type !== 'ValidateModeCompletedEvent') {
      return [];
    }
    const { report } = entry.payload;
    const address = `run:${journal.commandId}`;
    const titlePrefix = `${journal.command} ${journal.commandId}`;
    const chunk = (suffix: string, title: string, recorded: object, names: (string | undefined)[]): KnowledgeChunk => ({
      address: `${address}#${suffix}`,
      collection: 'Runs',
      content: JSON.stringify(recorded, null, 2),
      names: [...new Set(names.filter((name): name is string => !!name))],
      summary: JSON.stringify(recorded),
      title: `${titlePrefix} › ${title}`,
    });

    // Keep the report whole, summarized as the terminal words it.
    const chunks: KnowledgeChunk[] = [
      {
        ...chunk(
          'report',
          'report',
          report,
          report.intentChanges.map(({ moduleId }) => moduleId),
        ),
        summary: EventWordingUtility.word(entry)![0].text,
      },
    ];

    // Give each change, data loss, drift and failure a chunk of its own.
    report.intentChanges.forEach((change, i) => {
      const { moduleId, resourceId, terraformChanges } = change;
      chunks.push(
        chunk(`change-${i + 1}`, `intentChanges[${i}]`, change, [
          moduleId,
          resourceId,
          ...terraformChanges.map(({ address: terraformAddress }) => terraformAddress),
        ]),
      );
    });
    report.dataLoss.forEach((loss, i) => {
      chunks.push(chunk(`data-loss-${i + 1}`, `dataLoss[${i}]`, loss, [loss.moduleId, loss.resourceId, loss.address]));
    });
    report.drift.forEach((drift, i) => {
      chunks.push(chunk(`drift-${i + 1}`, `drift[${i}]`, drift, [drift.moduleId, drift.address]));
    });
    report.failures.forEach((failure, i) => {
      chunks.push(chunk(`failure-${i + 1}`, `failures[${i}]`, failure, [failure.moduleId]));
    });
    return chunks;
  }

  /**
   * The archive an address names: `archive:<commitId>`, `graph:<commitId>`, or `run:<commandId>` of a command whose
   * journal it holds. It is looked for among `archives`, then on remote state in the cache; a commit id found in
   * neither is downloaded into the cache.
   *
   * @throws {@link RemoteArchiveError} When the commit must be downloaded and cannot be.
   */
  private static async findNamedArchive(
    stateProvider: Exclude<ProjectStateProvider, { type: 'TestStateProvider' }>,
    archives: Archive[],
    address = '',
  ): Promise<Archive | undefined> {
    const [kind, id] = address.split('#')[0].split(/:(.*)/);
    if (kind !== 'archive' && kind !== 'graph' && kind !== 'run') {
      return undefined;
    }

    // Look among the archives on disk, then in the cache.
    const candidates = [...archives];
    if (stateProvider.type === 'RemoteStateProvider') {
      for (const commitId of await RemoteArchiveUtility.listCached(stateProvider)) {
        candidates.push({ commitId, directoryPath: RemoteArchiveUtility.getCacheDirectory(stateProvider, commitId) });
      }
    }

    // Find a commit by its id, downloading it from remote state when no archive holds it.
    if (kind === 'archive' || kind === 'graph') {
      const found = candidates.find(({ commitId }) => commitId === id);
      if (found || !id || stateProvider.type !== 'RemoteStateProvider') {
        return found;
      }
      const directoryPath = await RemoteArchiveUtility.download(stateProvider, id);
      return directoryPath ? { commitId: id, directoryPath } : undefined;
    }

    // Find a command by the archive holding its journal.
    for (const archive of candidates) {
      if (await JournalUtility.holdsCommand(archive.directoryPath, id)) {
        return archive;
      }
    }
    return undefined;
  }

  /**
   * An archive's lines in the map: its model graph and its commands, in the order they started.
   */
  private static listArchive(archive: Pick<Archive, 'commitId'>, chunks: KnowledgeChunk[]): string[] {
    const graph = chunks.find(({ address }) => address === `graph:${archive.commitId}`);
    return [
      graph ? `- ${graph.address} — ${graph.title}` : `Archive ${archive.commitId} holds no model graph.`,
      ...this.listCommands(chunks),
    ];
  }

  /**
   * The map's line of each command among `chunks`, in the order they started.
   */
  private static listCommands(chunks: KnowledgeChunk[]): string[] {
    return chunks
      .filter(({ address, collection }) => collection === 'Runs' && !address.includes('#'))
      .map(({ address, summary, title }) => `- ${address} — ${title}: ${summary}`);
  }

  /**
   * The newest sealed states the backend holds, in its order, each with when it was sealed where the backend says and
   * whether it is on disk, in the cache, or on the backend; then each archive on disk the backend does not list.
   * `hasOlder` is whether the backend holds sealed states beyond those it listed.
   *
   * @throws {@link RemoteArchiveError} When the backend cannot be read.
   */
  private static async listRemoteArchives(
    stateProvider: Extract<ProjectStateProvider, { type: 'RemoteStateProvider' }>,
    archives: LocalArchive[],
  ): Promise<{ hasOlder: boolean; listed: { commitId: string; summary: string }[] }> {
    const { hasOlder, states: sealed } = await RemoteArchiveUtility.listSealed(stateProvider);
    const cached = await RemoteArchiveUtility.listCached(stateProvider);
    const where = (commitId: string): string =>
      archives.some((archive) => archive.commitId === commitId)
        ? 'on disk'
        : cached.includes(commitId)
          ? 'in the cache'
          : 'on the backend';

    return {
      hasOlder,
      listed: [
        ...sealed.map(({ commitId, sealedAt }) => ({
          commitId,
          summary:
            sealedAt === undefined ? where(commitId) : `${AnswerUtility.formatInstant(sealedAt)}, ${where(commitId)}`,
        })),
        ...archives
          .filter((archive) => !sealed.some(({ commitId }) => commitId === archive.commitId))
          .map(({ commitId, takenAt }) => ({ commitId, summary: `${AnswerUtility.formatInstant(takenAt)}, on disk` })),
      ],
    };
  }

  /**
   * What an archive holds: the chunks of its model graph when it holds a `models.json`, and of its commands.
   */
  private static async readArchive(archive: Archive): Promise<ReadArchive> {
    const chunks = await this.readCommands(archive.directoryPath);
    const modelsPath = join(archive.directoryPath, 'models.json');
    if (!existsSync(modelsPath)) {
      return { chunks };
    }

    const { data } = JSON.parse(await readFile(modelsPath, 'utf8')) as { data: ModelSerializedOutput };
    return { chunks: [...this.chunkModelGraph(archive.commitId, data), ...chunks], graph: data };
  }

  /**
   * Every chunk of the commands whose journal sits in `directory`, in the order they started.
   */
  private static async readCommands(directory: string): Promise<KnowledgeChunk[]> {
    const journals = await JournalUtility.readJournals(directory);
    return journals
      .sort((a, b) => a.startedAt - b.startedAt)
      .flatMap((journal) => [this.chunkCommand(journal), ...this.chunkValidateReport(journal)]);
  }

  /**
   * An event as the terminal words it, one line each, or as its recorded type and payload where nothing words it.
   */
  private static renderEntry(entry: JournalEntry): string[] {
    const worded = EventWordingUtility.word(entry);
    if (!worded) {
      return [`${entry.type} ${JSON.stringify(entry.payload ?? {})}`];
    }
    return worded.map(({ level, metadata, text }) =>
      [`${level.toUpperCase()}: ${text}`, ...(Object.keys(metadata).length > 0 ? [JSON.stringify(metadata)] : [])].join(
        ' ',
      ),
    );
  }

  /**
   * The project's map: the current state's modules with their nodes, the run in progress, then the current and
   * previous archives with their commands, each by its address.
   */
  private static writeMap(
    stateProvider: Exclude<ProjectStateProvider, { type: 'TestStateProvider' }>,
    {
      current,
      inProgress,
      previous,
    }: { current?: LocalArchive; inProgress: KnowledgeChunk[]; previous?: LocalArchive },
    read: Map<string, ReadArchive>,
  ): string {
    const map = [
      "# The project's state",
      '`read` an address with this projectDirectory; `run:last` is the newest command. `search` the collection ' +
        'Archives for every archive on disk, newest first, and `read` an older one by its address.',
    ];
    if (stateProvider.type === 'RemoteStateProvider') {
      map.push(
        'State is remote: only the archives this machine sealed are on disk. `search` Archives asks the backend for ' +
          'every sealed state, and `read` of one not on disk downloads it once into a cache outside the project; ' +
          'each is a call to the backend.',
      );
    }

    // List the current state's modules, each with the nodes it built.
    if (current) {
      const { graph } = read.get(current.commitId)!;
      map.push('', `## Modules, as of archive ${current.commitId}`);
      if (!graph) {
        map.push(`Archive ${current.commitId} holds no model graph.`);
      }
      for (const [moduleId, { className }] of Object.entries(graph?.modules ?? {})) {
        map.push(`- ${moduleId} (${className})`);
        for (const [context, { nodeName }] of Object.entries(graph!.models).filter(
          ([, m]) => m.moduleId === moduleId,
        )) {
          map.push(`  - graph:${current.commitId}#${context} — ${nodeName}`);
        }
      }
    }

    // List the commands run since the last archive.
    map.push('', '## Run in progress');
    map.push(
      ...(inProgress.length > 0 ? this.listCommands(inProgress) : ['No command has run since the last archive.']),
    );

    // List what the current and previous archives hold.
    for (const [heading, archive, absent] of [
      ['Current state', current, 'No archive is on disk.'],
      ['Previous state', previous, 'No previous archive is on disk.'],
    ] as const) {
      if (!archive) {
        map.push('', `## ${heading}`, absent);
        continue;
      }
      map.push('', `## ${heading}: archive ${archive.commitId} (${AnswerUtility.formatInstant(archive.takenAt)})`);
      map.push(...this.listArchive(archive, read.get(archive.commitId)!.chunks));
    }
    return map.join('\n');
  }
}
