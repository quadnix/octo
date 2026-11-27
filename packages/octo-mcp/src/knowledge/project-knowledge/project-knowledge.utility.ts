import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalStateProvider, MODEL_STATE_FILE_NAME } from '@quadnix/octo';
import type { ModelSerializedOutput } from '@quadnix/octo/types';
import type { JournalEntry, JournalFile } from '@quadnix/octo-event-listeners/types';
import { EventWordingUtility } from '@quadnix/octo-event-listeners/wording';
import { AddressUtility } from '../../utilities/address/address.utility.js';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { JournalUtility } from '../../utilities/journal/journal.utility.js';
import { type ProjectStateProvider, ProjectUtility } from '../../utilities/project/project.utility.js';
import { RemoteArchiveUtility } from '../../utilities/remote-archive/remote-archive.utility.js';
import { KnowledgeIndexService } from '../knowledge-index/knowledge-index.service.js';
import type { KnowledgeChunk } from '../knowledge-index/knowledge-index.type.js';
import type { ModuleKnowledgeService } from '../module-knowledge/module-knowledge.service.js';
import { RuleKnowledgeUtility } from '../rule-knowledge/rule-knowledge.utility.js';

/**
 * The package octo's own modules are registered under, the first part of their class name in a model graph.
 */
const OCTO_MODULE_PACKAGE = '@octo';

/**
 * One archive of a project's state on disk, as its state provider lists it.
 */
type LocalArchive = Awaited<ReturnType<LocalStateProvider['listArchives']>>[number];

/**
 * One archive of a project's state: on disk, which includes a sealed remote state pulled into the archives folder.
 */
type Archive = Pick<LocalArchive, 'commitId' | 'directoryPath'>;

/**
 * The journal entry recording a validate's report.
 */
type ValidateCompletedEntry = Extract<JournalEntry, { type: 'ValidateModeCompletedEvent' }>;

/**
 * What a project's index is read for: the address being read, or the collection being looked up.
 */
type IndexRequest = { address?: string; collection?: string };

/**
 * What the commands in one folder hold that was read: every chunk of them, and the chunk of each command itself.
 */
type ReadCommands = { chunks: KnowledgeChunk[]; commands: KnowledgeChunk[] };

/**
 * What an archive holds that was read: its commands, and its model graph with the chunk standing for it.
 */
type ReadArchive = ReadCommands & { graph?: ModelSerializedOutput; graphChunk?: KnowledgeChunk };

/**
 * What a project's state records, read by archive, cut into chunks to look up: the commands of the run in progress,
 * and of the current and previous archives, each command with its validate report and its Terraform log, each
 * archive's model graph by node; every archive the state provider lists; the project's rules and indexed
 * code; and the map an agent reads first.
 * An older archive is read only when an address names it. On remote state, the backend is asked for every
 * sealed state only when the Archives collection is looked up, and one not on disk is downloaded
 * into the archives folder only when an address names it. Each chunk presents what octo recorded, worded as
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

    const code = await modules.describe(projectDirectory);
    const state = await this.readState(stateProvider, request, code.chunks);
    const rules = RuleKnowledgeUtility.read(projectDirectory);
    return new KnowledgeIndexService(
      [...state.chunks, ...rules.chunks, ...code.chunks],
      [state.map, '', ...rules.map, '', ...code.map].join('\n'),
    );
  }

  /**
   * The chunks and the map of a project's state: the run in progress at the top of the state directory, the
   * current and previous archives, and the archive `address` names. Every archive on disk is listed in `Archives`,
   * newest first, in the order its state provider gives; on remote state, looking up `Archives` lists the backend's
   * sealed states in its order instead, each saying whether it is on disk or on the backend. The map says where
   * each module's docs are, finding a module not octo's own among `codeChunks`, the project's code as read.
   *
   * @throws {@link RemoteArchiveError} When remote state must be read from the backend and cannot be.
   */
  static async readState(
    stateProvider: ProjectStateProvider,
    { address, collection }: IndexRequest,
    codeChunks: KnowledgeChunk[],
  ): Promise<{ chunks: KnowledgeChunk[]; map: string }> {
    if (stateProvider.type === 'TestStateProvider') {
      return {
        chunks: [],
        map: "# The project's state\nTestStateProvider keeps state in memory, so none is on disk.",
      };
    }

    // Download the commit the address names when remote state is missing it, then list the archives.
    const { id, kind } = AddressUtility.parse(address ?? '');
    const namesCommit = kind === 'archive' || kind === 'graph';
    if (namesCommit && id && stateProvider.type === 'RemoteStateProvider') {
      await RemoteArchiveUtility.download(stateProvider, id);
    }
    const archives = await new LocalStateProvider(stateProvider.statePath).listArchives();

    // Read the run in progress, then the current and previous archives and the one the address names.
    const [current, previous] = archives;
    const named = await this.findNamed(archives, kind, id);
    const inProgress = await this.readCommands(stateProvider.statePath);
    const read = new Map<string, ReadArchive>();
    for (const archive of [current, previous, named]) {
      if (archive && !read.has(archive.commitId)) {
        read.set(archive.commitId, await this.readArchive(archive));
      }
    }

    // List every archive, each read one with what it holds.
    const remote =
      collection === 'Archives' && stateProvider.type === 'RemoteStateProvider'
        ? await this.listRemoteArchives(stateProvider, archives)
        : undefined;
    const listed =
      remote ?? archives.map(({ commitId, takenAt }) => ({ commitId, summary: AnswerUtility.formatInstant(takenAt) }));
    const chunks = [
      ...inProgress.chunks,
      ...[...read.values()].flatMap((held) => held.chunks),
      ...this.chunkArchives(listed, read),
    ];
    return {
      chunks,
      map: this.writeMap(stateProvider, { current, inProgress: inProgress.commands, previous }, read, codeChunks),
    };
  }

  /**
   * The archives of the state, each as the entry listing it: its model graph and its commands when it was read.
   */
  private static chunkArchives(
    listed: { commitId: string; summary: string }[],
    read: Map<string, ReadArchive>,
  ): KnowledgeChunk[] {
    return listed.map(({ commitId, summary }) => {
      const held = read.get(commitId);
      return {
        address: `archive:${commitId}`,
        collection: 'Archives',
        content: held ? this.listArchive(commitId, held).join('\n') : summary,
        names: [commitId],
        summary,
        title: commitId,
      };
    });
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
   * One item of a validate's report, as recorded, named by the module, resource and address it concerns.
   */
  private static chunkReportItem(
    journal: JournalFile,
    suffix: string,
    title: string,
    recorded: object,
    names: (string | undefined)[],
  ): KnowledgeChunk {
    return {
      address: `run:${journal.commandId}#${suffix}`,
      collection: 'Runs',
      content: JSON.stringify(recorded, null, 2),
      names: [...new Set(names.filter((name): name is string => !!name))],
      summary: JSON.stringify(recorded),
      title: `${journal.command} ${journal.commandId} › ${title}`,
    };
  }

  /**
   * A validate's report: the report as recorded, then a chunk per change it plans, per data loss, per drift, and per
   * folder it could not plan, each as recorded.
   */
  private static chunkValidateReport(journal: JournalFile): KnowledgeChunk[] {
    const entry = journal.entries.find(
      (candidate): candidate is ValidateCompletedEntry => candidate.type === 'ValidateModeCompletedEvent',
    );
    if (!entry) {
      return [];
    }
    const { report } = entry.payload;
    // Keep the report whole, shown in full when its command is read and summarized as the terminal words it.
    const chunks: KnowledgeChunk[] = [
      {
        address: `run:${journal.commandId}#report`,
        collection: 'Runs',
        content: JSON.stringify(report, null, 2),
        inFull: true,
        names: [...new Set(report.intentChanges.flatMap(({ moduleId }) => moduleId ?? []))],
        summary: EventWordingUtility.word(entry)![0].text,
        title: `${journal.command} ${journal.commandId} › report`,
      },
    ];

    // Give each change, data loss, drift and failure a chunk of its own.
    const lists: [string, string, { names: (string | undefined)[]; recorded: object }[]][] = [
      [
        'change',
        'intentChanges',
        report.intentChanges.map((change) => ({
          names: [change.moduleId, change.resourceId, ...change.terraformChanges.map(({ address }) => address)],
          recorded: change,
        })),
      ],
      [
        'data-loss',
        'dataLoss',
        report.dataLoss.map((loss) => ({ names: [loss.moduleId, loss.resourceId, loss.address], recorded: loss })),
      ],
      ['drift', 'drift', report.drift.map((drift) => ({ names: [drift.moduleId, drift.address], recorded: drift }))],
      ['failure', 'failures', report.failures.map((failure) => ({ names: [failure.moduleId], recorded: failure }))],
    ];
    for (const [suffix, title, items] of lists) {
      items.forEach(({ names, recorded }, index) => {
        chunks.push(this.chunkReportItem(journal, `${suffix}-${index + 1}`, `${title}[${index}]`, recorded, names));
      });
    }
    return chunks;
  }

  /**
   * The archive holding the journal of the command `commandId`.
   */
  private static async findByCommand(archives: Archive[], commandId: string): Promise<Archive | undefined> {
    for (const archive of archives) {
      if (await JournalUtility.holdsCommand(archive.directoryPath, commandId)) {
        return archive;
      }
    }
    return undefined;
  }

  /**
   * The archive named by an address of `kind` and `id`, or `undefined` when the address names none.
   */
  private static async findNamed(
    archives: Archive[],
    kind: string | undefined,
    id: string,
  ): Promise<Archive | undefined> {
    if (kind === 'archive' || kind === 'graph') {
      return archives.find(({ commitId }) => commitId === id);
    }
    if (kind === 'run') {
      return this.findByCommand(archives, id);
    }
    return undefined;
  }

  /**
   * An archive's lines in the map: its model graph and its commands, in the order they started.
   */
  private static listArchive(commitId: string, { commands, graphChunk }: ReadArchive): string[] {
    return [
      graphChunk ? `- ${graphChunk.address} — ${graphChunk.title}` : `Archive ${commitId} holds no model graph.`,
      ...this.listCommands(commands),
    ];
  }

  /**
   * The map's line of each of `commands`, in the order they started.
   */
  private static listCommands(commands: KnowledgeChunk[]): string[] {
    return commands.map(({ address, summary, title }) => `- ${address} — ${title}: ${summary}`);
  }

  /**
   * The map's section on the modules of the archive `commitId`, each with the nodes it built. A module not octo's own
   * says where its docs are: the address of its class among `codeChunks`, the project's code as read, or that
   * `index_modules` reads them.
   */
  private static listModules(
    commitId: string,
    graph: ModelSerializedOutput | undefined,
    codeChunks: KnowledgeChunk[],
  ): string[] {
    const lines = [`## Modules, as of archive ${commitId}`];
    if (!graph) {
      return [...lines, `Archive ${commitId} holds no model graph.`];
    }

    // Group the nodes by the module that built them.
    const contextsByModule = new Map<string, [string, string][]>();
    for (const [context, { moduleId, nodeName }] of Object.entries(graph.models)) {
      contextsByModule.set(moduleId, [...(contextsByModule.get(moduleId) ?? []), [context, nodeName]]);
    }
    for (const [moduleId, { className }] of Object.entries(graph.modules)) {
      // Say where the docs of a module not octo's own are; octo's are in the docs maps.
      const [packageName, name] = className.split('/');
      const codeChunk = codeChunks.find(({ title }) => title === name);
      const docs =
        packageName === OCTO_MODULE_PACKAGE
          ? ''
          : codeChunk
            ? ` — its docs: ${codeChunk.address}`
            : " — the project's own code or a library; `index_modules` reads its docs, and changes nothing";
      lines.push(
        `- ${moduleId} (${className})${docs}`,
        ...(contextsByModule.get(moduleId) ?? []).map(
          ([context, nodeName]) => `  - graph:${commitId}#${context} — ${nodeName}`,
        ),
      );
    }
    return lines;
  }

  /**
   * Every sealed state the backend holds, in its order, each with when it was sealed where the backend says and
   * whether it is on disk or on the backend; then each archive on disk the backend does not list.
   *
   * @throws {@link RemoteArchiveError} When the backend cannot be read.
   */
  private static async listRemoteArchives(
    stateProvider: Extract<ProjectStateProvider, { type: 'RemoteStateProvider' }>,
    archives: LocalArchive[],
  ): Promise<{ commitId: string; summary: string }[]> {
    const sealed = await RemoteArchiveUtility.listSealed(stateProvider);
    const onDisk = new Set(archives.map(({ commitId }) => commitId));
    const sealedIds = new Set(sealed.map(({ commitId }) => commitId));
    const where = (commitId: string): string => (onDisk.has(commitId) ? 'on disk' : 'on the backend');

    return [
      ...sealed.map(({ commitId, sealedAt }) => ({
        commitId,
        summary:
          sealedAt === undefined ? where(commitId) : `${AnswerUtility.formatInstant(sealedAt)}, ${where(commitId)}`,
      })),
      ...archives
        .filter(({ commitId }) => !sealedIds.has(commitId))
        .map(({ commitId, takenAt }) => ({ commitId, summary: `${AnswerUtility.formatInstant(takenAt)}, on disk` })),
    ];
  }

  /**
   * The map's section on the current or previous archive under `heading`, or `absent` when there is none.
   */
  private static listStateArchive(
    heading: string,
    archive: LocalArchive | undefined,
    absent: string,
    read: Map<string, ReadArchive>,
  ): string[] {
    if (!archive) {
      return [`## ${heading}`, absent];
    }
    return [
      `## ${heading}: archive ${archive.commitId} (${AnswerUtility.formatInstant(archive.takenAt)})`,
      ...this.listArchive(archive.commitId, read.get(archive.commitId)!),
    ];
  }

  /**
   * What an archive holds: the chunks of its model graph when it holds a `models.json`, and of its commands.
   */
  private static async readArchive(archive: Archive): Promise<ReadArchive> {
    const { chunks, commands } = await this.readCommands(archive.directoryPath);
    const modelsPath = join(archive.directoryPath, MODEL_STATE_FILE_NAME);
    if (!existsSync(modelsPath)) {
      return { chunks, commands };
    }

    const { data } = JSON.parse(await readFile(modelsPath, 'utf8')) as { data: ModelSerializedOutput };
    const graphChunks = this.chunkModelGraph(archive.commitId, data);
    return { chunks: [...graphChunks, ...chunks], commands, graph: data, graphChunk: graphChunks[0] };
  }

  /**
   * The commands whose journal sits in `directory`, in the order they started: each with its validate report's
   * chunks among `chunks`, and by itself among `commands`.
   */
  private static async readCommands(directory: string): Promise<ReadCommands> {
    const journals = await JournalUtility.readJournals(directory);
    const read: ReadCommands = { chunks: [], commands: [] };
    for (const journal of journals.sort((a, b) => a.startedAt - b.startedAt)) {
      const command = this.chunkCommand(journal);
      read.commands.push(command);
      read.chunks.push(command, ...this.chunkValidateReport(journal));
    }
    return read;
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
   * The project's map: the current state's modules with their nodes and where each module's docs are, the run in
   * progress, then the current and previous archives with their commands, each by its address.
   */
  private static writeMap(
    stateProvider: Exclude<ProjectStateProvider, { type: 'TestStateProvider' }>,
    {
      current,
      inProgress,
      previous,
    }: { current?: LocalArchive; inProgress: KnowledgeChunk[]; previous?: LocalArchive },
    read: Map<string, ReadArchive>,
    codeChunks: KnowledgeChunk[],
  ): string {
    const map = [
      "# The project's state",
      '`read` an address with this projectDirectory; `run:last` is the newest command. `search` the collection ' +
        'Archives for every archive on disk, newest first, and `read` an older one by its address.',
    ];
    if (stateProvider.type === 'RemoteStateProvider') {
      map.push(
        'State is remote: only the archives this machine sealed are on disk. `search` Archives asks the backend for ' +
          'every sealed state, and `read` of one not on disk downloads it once into the archives folder of its state; ' +
          'each is a call to the backend.',
      );
    }

    return [
      ...map,
      ...(current ? ['', ...this.listModules(current.commitId, read.get(current.commitId)?.graph, codeChunks)] : []),
      '',
      '## Run in progress',
      ...(inProgress.length > 0 ? this.listCommands(inProgress) : ['No command has run since the last archive.']),
      '',
      ...this.listStateArchive('Current state', current, 'No archive is on disk.', read),
      '',
      ...this.listStateArchive('Previous state', previous, 'No previous archive is on disk.', read),
    ].join('\n');
  }
}
