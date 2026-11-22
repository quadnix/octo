import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { LocalStateProvider } from '@quadnix/octo';
import type { ModelSerializedOutput } from '@quadnix/octo/types';
import type { JournalFile, RecordedError, TerraformLogFile } from '@quadnix/octo-event-listeners/types';
import { AnswerUtility } from '../utilities/answer/answer.utility.js';
import { type ProjectStateProvider, ProjectUtility } from '../utilities/project/project.utility.js';
import { type KnowledgeChunk, KnowledgeIndex } from './knowledge-index.js';

/**
 * One archive of a project's state, as its state provider lists it.
 */
type Archive = Awaited<ReturnType<LocalStateProvider['listArchives']>>[number];

/**
 * What an archive holds that was read: the chunks of its commands and its graph, and the graph itself.
 */
type ReadArchive = { chunks: KnowledgeChunk[]; graph?: ModelSerializedOutput };

/**
 * What a project's state records, read by archive, cut into chunks to look up: the commands of the run in progress,
 * and of the current and previous archives, each command with its Terraform output by unit and each error on its
 * own, each archive's model graph by node; every archive the state provider lists; and the map an agent reads first.
 * An older archive is read only when an address names it.
 */
export class ProjectKnowledge {
  static readonly JOURNAL_FILE_PATTERN = /^journal\.(\d+-[0-9a-f]{8})\.([a-z-]+)\.json$/;

  /**
   * A Terraform line's level and unit, as Terragrunt writes them: `STDOUT [image-module] terraform: …`.
   */
  static readonly UNIT_LINE_PATTERN = /^(?:[A-Z]+\s+)?\[([\w.-]+)\]\s(.*)$/;

  /**
   * The index of a project's state, with the archive `address` names read too, or `undefined` when the directory
   * holds no definition file.
   */
  static async readIndex(projectDirectory: string, address?: string): Promise<KnowledgeIndex | undefined> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return undefined;
    }
    const { chunks, map } = await this.readState(stateProvider, address);
    return new KnowledgeIndex(chunks, map);
  }

  /**
   * The chunks and the map of a project's state: the run in progress at the top of the state directory, the
   * current and previous archives, and the archive `address` names. Every archive is listed in `Archives`, newest
   * first, in the order its state provider gives.
   */
  static async readState(
    stateProvider: ProjectStateProvider,
    address?: string,
  ): Promise<{ chunks: KnowledgeChunk[]; map: string }> {
    // List the archives, and pick those to read.
    const archives = await new LocalStateProvider(stateProvider.statePath).listArchives();
    const [current, previous] = archives;
    const named = await this.findNamedArchive(archives.slice(2), address);

    // Read the run in progress, then each archive picked.
    const inProgress = await this.readCommands(stateProvider.statePath);
    const read = new Map<string, ReadArchive>();
    for (const archive of [current, previous, named].filter((entry): entry is Archive => !!entry)) {
      read.set(archive.commitId, await this.readArchive(archive));
    }

    // List every archive, each read one with what it holds.
    const archiveChunks = archives.map((archive): KnowledgeChunk => {
      const summary = AnswerUtility.formatInstant(archive.takenAt);
      const held = read.get(archive.commitId);
      return {
        address: `archive:${archive.commitId}`,
        collection: 'Archives',
        content: held ? this.listArchive(archive, held.chunks).join('\n') : summary,
        names: [archive.commitId],
        summary,
        title: archive.commitId,
      };
    });

    const chunks = [...inProgress, ...[...read.values()].flatMap((held) => held.chunks), ...archiveChunks];
    return { chunks, map: this.writeMap(stateProvider, { current, inProgress, previous }, read) };
  }

  /**
   * One command of the journal: how it ended, the modules it ran, and every error it recorded. A `commit` or `unlock`
   * seals the run before it can record finishing, so one that reached the seal reads as having sealed it.
   */
  private static chunkCommand(journal: JournalFile): KnowledgeChunk {
    const errors: string[] = [];
    const modules: string[] = [];
    let nextStep: string | undefined;
    let outcome = 'running or killed';
    let report: string | undefined;
    for (const entry of journal.entries) {
      if (entry.type === 'AppUnlockingEvent' && outcome === 'running or killed') {
        outcome = 'sealed the run';
      } else if (entry.type === 'ValidateModeCompletedEvent') {
        const { dataLoss, drift, intentChanges } = entry.payload.report;
        report = `${intentChanges.length} changes, ${dataLoss.length} with data loss, ${drift.length} drifted.`;
      } else if (entry.type === 'CommandFinishedEvent') {
        outcome = 'succeeded';
      } else if (entry.type === 'CommandFailedEvent') {
        outcome = 'failed';
        errors.push(this.describeError(entry.payload.error));
        nextStep = entry.payload.nextStep;
      } else if (entry.type === 'ModeFailedEvent') {
        errors.push(this.describeError(entry.payload.error));
      } else if (entry.type === 'ModuleEvent') {
        modules.push(entry.payload.moduleId);
      }
    }

    const title = `${journal.command} ${journal.commandId} (${outcome})`;
    const content = [
      `Started ${AnswerUtility.formatInstant(journal.startedAt)} on octo ${journal.octoVersion ?? 'unknown'}.`,
      ...(journal.parentCommandId ? [`Started by command ${journal.parentCommandId}.`] : []),
      ...(modules.length > 0 ? [`Modules: ${modules.join(', ')}.`] : []),
      ...[...new Set(errors)].map((error) => `- ${error}`),
      ...(nextStep ? [`Next step: ${nextStep}`] : []),
    ].join('\n');
    return {
      address: `run:${journal.commandId}`,
      collection: 'Runs',
      content,
      names: [...new Set([...modules, ...errors.map((error) => error.split(':')[0])])],
      summary: errors[0] ?? report ?? `${journal.command} ${outcome}.`,
      title,
    };
  }

  /**
   * One commit's model graph: a chunk naming every module, and one per model.
   */
  private static chunkModelGraph(commitId: string, graph: ModelSerializedOutput, committed: boolean): KnowledgeChunk[] {
    const run = committed ? `Commit ${commitId}` : `Run ${commitId}, released without a commit`;
    const address = `graph:${commitId}`;
    const modules = Object.entries(graph.modules).map(([moduleId, { className }]) => `- ${moduleId} (${className})`);
    const chunks: KnowledgeChunk[] = [
      {
        address,
        collection: 'Graphs',
        content: [`# The model graph of ${run}`, ...modules].join('\n'),
        names: Object.keys(graph.modules),
        summary: `${committed ? 'Committed' : 'Released without a commit'}: ${Object.keys(graph.models).length} models from ${modules.length} modules.`,
        title: run,
      },
    ];

    for (const [context, { className, model, moduleId, nodeName }] of Object.entries(graph.models)) {
      chunks.push({
        address: `${address}#${context}`,
        collection: 'Graphs',
        content: [
          `${nodeName} ${context}, built by ${moduleId} (${className}).`,
          '```json',
          JSON.stringify(model, null, 2),
          '```',
        ].join('\n'),
        names: [moduleId, className.split('/').pop()!, ...context.split(',').flatMap((part) => part.split('='))],
        summary: `${nodeName} built by ${moduleId}.`,
        title: `${run} › ${nodeName} ${context}`,
      });
    }
    return chunks;
  }

  /**
   * One command's Terraform output: one chunk per unit, and one per error a unit printed.
   */
  private static chunkTerraformLog(terraformLog: TerraformLogFile): KnowledgeChunk[] {
    // Sort every line under the unit Terragrunt names on it.
    const text = terraformLog.outputs
      .map((record) => (record.type === 'output' ? record.text : ''))
      .join('')
      .split('\n');
    const units = new Map<string, string[]>();
    for (const line of text.filter((textLine) => textLine.trim() !== '')) {
      const match = line.match(this.UNIT_LINE_PATTERN);
      const unit = match?.[1] ?? 'terragrunt';
      units.set(unit, [...(units.get(unit) ?? []), match?.[2] ?? line]);
    }

    // Write each unit, then each error block in it.
    const chunks: KnowledgeChunk[] = [];
    const address = `run:${terraformLog.commandId}`;
    for (const [unit, lines] of units) {
      const content = lines.join('\n');
      chunks.push({
        address: `${address}#${unit}`,
        collection: 'Runs',
        content,
        names: [unit, ...new Set(content.match(/\b(?:data\.)?aws_[a-z0-9_]+\.[\w-]+/g) ?? [])],
        summary: `${lines.length} lines Terraform printed for ${unit}.`,
        title: `${terraformLog.command} ${terraformLog.commandId} › ${unit}`,
      });

      let errorCount = 0;
      for (let i = 0; i < lines.length; i++) {
        if (!/Error:/.test(lines[i])) {
          continue;
        }
        const end = lines.findIndex((line, j) => j > i && /╵|^\s*$/.test(line.replace(/^terraform:\s*/, '')));
        const block = lines.slice(i, end === -1 ? Math.min(lines.length, i + 40) : end + 1);
        errorCount += 1;
        const heading = block[0].replace(/^.*Error:\s*/, '');
        chunks.push({
          address: `${address}#${unit}-error-${errorCount}`,
          collection: 'Runs',
          content: block.join('\n'),
          names: [
            unit,
            ...new Set(
              block.join('\n').match(/\b(?:data\.)?aws_[a-z0-9_]+\.[\w-]+|\b[A-Z][a-z]+(?:[A-Z][a-z]+)+\b/g) ?? [],
            ),
          ],
          summary: `Error: ${heading}`,
          title: `${terraformLog.command} ${terraformLog.commandId} › ${unit} › Error: ${heading}`,
        });
        i += block.length - 1;
      }
    }
    return chunks;
  }

  /**
   * A validate's report: a summary of it, then a chunk per change it plans, per data loss, per drift, and per
   * folder it could not plan.
   */
  private static chunkValidateReport(journal: JournalFile): KnowledgeChunk[] {
    const entry = journal.entries.find((e) => e.type === 'ValidateModeCompletedEvent');
    if (entry?.type !== 'ValidateModeCompletedEvent') {
      return [];
    }
    const { report } = entry.payload;
    const address = `run:${journal.commandId}`;
    const titlePrefix = `${journal.command} ${journal.commandId}`;
    const chunk = (suffix: string, title: string, lines: string[], names: (string | undefined)[]): KnowledgeChunk => ({
      address: `${address}#${suffix}`,
      collection: 'Runs',
      content: lines.join('\n'),
      names: [...new Set(names.filter((name): name is string => !!name))],
      summary: lines[0],
      title: `${titlePrefix} › ${title}`,
    });

    // Summarize it.
    const chunks: KnowledgeChunk[] = [
      chunk(
        'report',
        'Validate report',
        [
          `Confidence ${report.confidence}: ${report.intentChanges.length} changes, ${report.dataLoss.length} ` +
            `with data loss, ${report.drift.length} drifted, ${report.failures.length} folders not planned, ` +
            `${report.moves.length} moved, ${report.uncertain.length} uncertain, ` +
            `${report.attributedChanges.length} attributed.`,
          ...report.intentChanges.map(
            ({ moduleId, octoAction, resourceId, terraformChanges }) =>
              `- ${moduleId ?? 'no module'}: ${octoAction} ${resourceId} ` +
              `(${terraformChanges.map(({ tfActions }) => tfActions.join('+')).join(', ') || 'no Terraform change'})`,
          ),
          ...report.moves.map(
            ({ fromModuleId, moduleId, resourceId }) => `- moved ${resourceId}: ${fromModuleId} → ${moduleId}`,
          ),
          ...report.attributedChanges.map(
            ({ address: tfAddress, causeKind, causeResourceId, tfActions }) =>
              `- ${tfActions.join('+')} ${tfAddress}, caused by ${causeResourceId} (${causeKind})`,
          ),
          ...report.uncertain.map(({ address: tfAddress, reason }) => `- uncertain ${tfAddress}: ${reason}`),
          ...report.notes.map(({ message }) => `- note: ${message}`),
        ],
        report.intentChanges.map(({ moduleId }) => moduleId),
      ),
    ];

    // Give each change, data loss, drift and failure a chunk of its own.
    report.intentChanges.forEach(({ moduleId, octoAction, reason, resourceId, terraformChanges }, i) => {
      chunks.push(
        chunk(
          `change-${i + 1}`,
          `${octoAction} ${resourceId}`,
          [
            `${moduleId ?? 'No module'} will ${octoAction} ${resourceId}${reason ? `: ${reason}` : ''}.`,
            ...terraformChanges.flatMap(({ address: tfAddress, changedFields, tfActions: actions }) => [
              `- ${actions.join('+')} ${tfAddress}`,
              ...changedFields.map(({ field, from, to }) => `  - ${field}: ${from} → ${to}`),
            ]),
          ],
          [moduleId, resourceId, ...terraformChanges.map(({ address: tfAddress }) => tfAddress)],
        ),
      );
    });
    report.dataLoss.forEach(({ address: tfAddress, message, moduleId, resourceId }, i) => {
      chunks.push(
        chunk(
          `data-loss-${i + 1}`,
          `Data loss › ${resourceId}`,
          [`${message} (${tfAddress} in ${moduleId})`],
          [moduleId, resourceId, tfAddress],
        ),
      );
    });
    report.drift.forEach(({ address: tfAddress, moduleId, tfActions }, i) => {
      chunks.push(
        chunk(
          `drift-${i + 1}`,
          `Drift › ${tfAddress}`,
          [`${tfAddress} in ${moduleId} drifted from intent: Terraform plans ${tfActions.join('+')}.`],
          [moduleId, tfAddress],
        ),
      );
    });
    report.failures.forEach(({ message, moduleId }, i) => {
      chunks.push(chunk(`failure-${i + 1}`, `Not planned › ${moduleId ?? 'unknown'}`, [message], [moduleId]));
    });
    return chunks;
  }

  /**
   * An error as its journal entry records it: its class, then its message.
   */
  private static describeError(error: RecordedError): string {
    return `${error.className ?? error.name}: ${error.message}`;
  }

  /**
   * The archive among `archives` an address names: `archive:<commitId>`, `graph:<commitId>`, or `run:<commandId>`
   * of a command whose journal it holds.
   */
  private static async findNamedArchive(archives: Archive[], address = ''): Promise<Archive | undefined> {
    const [kind, id] = address.split('#')[0].split(/:(.*)/);
    if (kind === 'archive' || kind === 'graph') {
      return archives.find(({ commitId }) => commitId === id);
    }
    if (kind !== 'run') {
      return undefined;
    }

    for (const archive of archives) {
      const files = await readdir(archive.directoryPath);
      if (files.some((file) => file.match(this.JOURNAL_FILE_PATTERN)?.[1] === id)) {
        return archive;
      }
    }
    return undefined;
  }

  /**
   * Whether a run's archive holds a commit that completed, rather than a run released without one.
   */
  private static async isCommitted(archiveDirectory: string): Promise<boolean> {
    for (const file of (await readdir(archiveDirectory)).filter((name) => /\.commit\.json$/.test(name))) {
      const journal = JSON.parse(await readFile(join(archiveDirectory, file), 'utf8')) as JournalFile;
      if (journal.entries.some(({ type }) => type === 'CommitModeCompletedEvent')) {
        return true;
      }
    }
    return false;
  }

  /**
   * An archive's lines in the map: its model graph and its commands, in the order they ran.
   */
  private static listArchive(archive: Archive, chunks: KnowledgeChunk[]): string[] {
    const graph = chunks.find(({ address }) => address === `graph:${archive.commitId}`);
    return [
      graph ? `- ${graph.address} — ${graph.summary}` : `Archive ${archive.commitId} holds no model graph.`,
      ...this.listCommands(chunks),
    ];
  }

  /**
   * The map's line of each command among `chunks`, in the order they ran.
   */
  private static listCommands(chunks: KnowledgeChunk[]): string[] {
    return chunks
      .filter(({ address, collection }) => collection === 'Runs' && !address.includes('#'))
      .map(({ address, summary, title }) => `- ${address} — ${title}: ${summary}`);
  }

  /**
   * What an archive holds: the chunks of its commands, and of its model graph when it holds a `models.json`.
   */
  private static async readArchive(archive: Archive): Promise<ReadArchive> {
    const chunks = await this.readCommands(archive.directoryPath);
    const modelsPath = join(archive.directoryPath, 'models.json');
    if (!existsSync(modelsPath)) {
      return { chunks };
    }

    const { data } = JSON.parse(await readFile(modelsPath, 'utf8')) as { data: ModelSerializedOutput };
    const committed = await this.isCommitted(archive.directoryPath);
    return { chunks: [...this.chunkModelGraph(archive.commitId, data, committed), ...chunks], graph: data };
  }

  /**
   * Every chunk of the commands whose journal sits in `directory`, in the order they started.
   */
  private static async readCommands(directory: string): Promise<KnowledgeChunk[]> {
    if (!existsSync(directory)) {
      return [];
    }

    const journals: { file: string; journal: JournalFile }[] = [];
    for (const file of (await readdir(directory)).filter((name) => this.JOURNAL_FILE_PATTERN.test(name))) {
      journals.push({ file, journal: JSON.parse(await readFile(join(directory, file), 'utf8')) as JournalFile });
    }

    const chunks: KnowledgeChunk[] = [];
    for (const { file, journal } of journals.sort((a, b) => a.journal.startedAt - b.journal.startedAt)) {
      chunks.push(this.chunkCommand(journal), ...this.chunkValidateReport(journal));

      const terraformLogPath = join(directory, file.replace(/\.json$/, '.terraform.json'));
      if (existsSync(terraformLogPath)) {
        const terraformLog = JSON.parse(await readFile(terraformLogPath, 'utf8')) as TerraformLogFile;
        chunks.push(...this.chunkTerraformLog(terraformLog));
      }
    }
    return chunks;
  }

  /**
   * The project's map: the current state's modules with their nodes, the run in progress, then the current and
   * previous archives with their commands, each by its address.
   */
  private static writeMap(
    stateProvider: ProjectStateProvider,
    { current, inProgress, previous }: { current?: Archive; inProgress: KnowledgeChunk[]; previous?: Archive },
    read: Map<string, ReadArchive>,
  ): string {
    const map = [
      "# The project's state",
      '`read` an address with this projectDirectory; `run:last` is the newest command. `search` the collection ' +
        'Archives for every archive on disk, newest first, and `read` an older one by its address.',
    ];
    if (stateProvider.type === 'RemoteStateProvider') {
      map.push('State is remote: only the archives this machine sealed are on disk; the backend holds them all.');
    }

    // List the current state's modules, each with the nodes it built.
    if (current) {
      const { graph } = read.get(current.commitId)!;
      map.push('', `## Modules, as of archive ${current.commitId}`);
      if (!graph) {
        map.push(`Archive ${current.commitId} holds no model graph.`);
      }
      for (const [moduleId, { className }] of Object.entries(graph?.modules ?? {})) {
        map.push(`- ${moduleId} (${className.split('/').pop()})`);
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
