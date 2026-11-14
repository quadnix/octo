import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ModelSerializedOutput } from '@quadnix/octo/types';
import type { JournalFile, RecordedError, TerraformLogFile } from '@quadnix/octo-event-listeners/types';
import { AnswerUtility } from '../utilities/answer/answer.utility.js';
import { ProjectUtility } from '../utilities/project/project.utility.js';
import { type KnowledgeChunk, KnowledgeIndex } from './knowledge-index.js';

/**
 * What a project's state records, cut into chunks to search: each command of its journal, the Terraform output of
 * each command by unit with each error on its own, and the model graph of each commit by node; and the map an agent
 * reads first.
 */
export class ProjectKnowledge {
  static readonly JOURNAL_FILE_PATTERN = /^journal\.(\d+-[0-9a-f]{8})\.([a-z-]+)\.json$/;

  /**
   * How many of the newest commits and commands the map lists; older ones are still read and searched.
   */
  static readonly MAP_LIMIT = 10;

  /**
   * A Terraform line's level and unit, as Terragrunt writes them: `STDOUT [image-module] terraform: …`.
   */
  static readonly UNIT_LINE_PATTERN = /^(?:[A-Z]+\s+)?\[([\w.-]+)\]\s(.*)$/;

  /**
   * Every chunk the state directory and its archives hold.
   */
  static async readChunks(stateDirectory: string): Promise<KnowledgeChunk[]> {
    const chunks: KnowledgeChunk[] = [];

    // Read the commands, wherever their journal sits.
    const directories = [stateDirectory];
    const archivesDirectory = join(stateDirectory, 'archives');
    const commitIds = existsSync(archivesDirectory) ? (await readdir(archivesDirectory)).sort() : [];
    directories.push(...commitIds.map((commitId) => join(archivesDirectory, commitId)));
    for (const directory of directories.filter((path) => existsSync(path))) {
      for (const file of (await readdir(directory)).filter((name) => this.JOURNAL_FILE_PATTERN.test(name))) {
        const journal = JSON.parse(await readFile(join(directory, file), 'utf8')) as JournalFile;
        chunks.push(this.chunkCommand(journal), ...this.chunkValidateReport(journal));

        const terraformLogPath = join(directory, file.replace(/\.json$/, '.terraform.json'));
        if (existsSync(terraformLogPath)) {
          const terraformLog = JSON.parse(await readFile(terraformLogPath, 'utf8')) as TerraformLogFile;
          chunks.push(...this.chunkTerraformLog(terraformLog));
        }
      }
    }

    // Read the model graph of each run, and whether it was committed or released without a commit.
    for (const commitId of commitIds) {
      const modelsPath = join(archivesDirectory, commitId, 'models.json');
      if (existsSync(modelsPath)) {
        const { data } = JSON.parse(await readFile(modelsPath, 'utf8')) as { data: ModelSerializedOutput };
        chunks.push(...this.chunkModelGraph(commitId, data, await this.isCommitted(join(archivesDirectory, commitId))));
      }
    }

    return chunks;
  }

  /**
   * The index of a project's state, or `undefined` when the directory holds no definition file.
   */
  static async readIndex(projectDirectory: string): Promise<KnowledgeIndex | undefined> {
    const stateProvider = await ProjectUtility.readStateProvider(projectDirectory);
    if (!stateProvider) {
      return undefined;
    }
    const chunks = await this.readChunks(stateProvider.statePath);
    return new KnowledgeIndex(chunks, await this.readMap(stateProvider.statePath, chunks));
  }

  /**
   * The project's map: each module of the newest commit with its intent and its nodes, then the newest commits and
   * commands, each by its address.
   */
  static async readMap(stateDirectory: string, chunks: KnowledgeChunk[]): Promise<string> {
    const map = [
      "# The project's state",
      'Each module of the newest commit with its intent, then the newest runs and commands. `read` an address ' +
        'with this projectDirectory; `run:last` is the newest command.',
    ];

    // List the modules of the newest commit, each with its intent and the nodes it built.
    const archivesDirectory = join(stateDirectory, 'archives');
    const commitIds = existsSync(archivesDirectory) ? (await readdir(archivesDirectory)).sort().reverse() : [];
    let latestCommitId: string | undefined;
    for (const commitId of commitIds) {
      const archiveDirectory = join(archivesDirectory, commitId);
      if (existsSync(join(archiveDirectory, 'models.json')) && (await this.isCommitted(archiveDirectory))) {
        latestCommitId = commitId;
        break;
      }
    }
    if (latestCommitId) {
      const { data } = JSON.parse(await readFile(join(archivesDirectory, latestCommitId, 'models.json'), 'utf8')) as {
        data: ModelSerializedOutput;
      };
      map.push('', `## Modules, as of commit ${latestCommitId}`);
      for (const [moduleId, { className, intent }] of Object.entries(data.modules)) {
        map.push(`- ${moduleId} (${className.split('/').pop()}): ${intent ?? 'no intent written'}`);
        for (const [context, { nodeName }] of Object.entries(data.models).filter(([, m]) => m.moduleId === moduleId)) {
          map.push(`  - graph:${latestCommitId}#${context} — ${nodeName}`);
        }
      }
    } else {
      map.push('', 'Nothing is committed yet.');
    }

    // List the newest commits and commands, newest first.
    const newest = (source: KnowledgeChunk['source']): KnowledgeChunk[] =>
      chunks
        .filter((chunk) => chunk.source === source && !chunk.address.includes('#'))
        .sort((a, b) => b.address.localeCompare(a.address))
        .slice(0, this.MAP_LIMIT);
    map.push('', '## Runs, newest first');
    map.push(...newest('graph').map(({ address, summary }) => `- ${address} — ${summary}`));
    map.push('', '## Commands, newest first');
    map.push(...newest('run').map(({ address, summary, title }) => `- ${address} — ${title}: ${summary}`));
    return map.join('\n');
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
      content,
      keywords: [journal.command, outcome],
      names: [...new Set([...modules, ...errors.map((error) => error.split(':')[0])])],
      source: 'run',
      summary: errors[0] ?? report ?? `${journal.command} ${outcome}.`,
      title,
    };
  }

  /**
   * One commit's model graph: a chunk naming every module, and one per model with its module's intent.
   */
  private static chunkModelGraph(commitId: string, graph: ModelSerializedOutput, committed: boolean): KnowledgeChunk[] {
    const run = committed ? `Commit ${commitId}` : `Run ${commitId}, released without a commit`;
    const address = `graph:${commitId}`;
    const modules = Object.entries(graph.modules).map(([moduleId, { className }]) => `- ${moduleId} (${className})`);
    const chunks: KnowledgeChunk[] = [
      {
        address,
        content: [`# The model graph of ${run}`, ...modules].join('\n'),
        keywords: ['model graph'],
        names: Object.keys(graph.modules),
        source: 'graph',
        summary: `${committed ? 'Committed' : 'Released without a commit'}: ${Object.keys(graph.models).length} models from ${modules.length} modules.`,
        title: run,
      },
    ];

    for (const [context, { className, model, moduleId, nodeName }] of Object.entries(graph.models)) {
      const intent = graph.modules[moduleId]?.intent;
      chunks.push({
        address: `${address}#${context}`,
        content: [
          `${nodeName} ${context}, built by ${moduleId} (${className}).`,
          ...(intent ? [`Intent: ${intent}`] : []),
          '```json',
          JSON.stringify(model, null, 2),
          '```',
        ].join('\n'),
        keywords: [nodeName, ...(intent ? ['intent'] : [])],
        names: [moduleId, className.split('/').pop()!, ...context.split(',').flatMap((part) => part.split('='))],
        source: 'graph',
        summary: intent ?? `${nodeName} built by ${moduleId}.`,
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
        content,
        keywords: [terraformLog.command],
        names: [unit, ...new Set(content.match(/\b(?:data\.)?aws_[a-z0-9_]+\.[\w-]+/g) ?? [])],
        source: 'run',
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
          content: block.join('\n'),
          keywords: [terraformLog.command, 'error', 'failed'],
          names: [
            unit,
            ...new Set(
              block.join('\n').match(/\b(?:data\.)?aws_[a-z0-9_]+\.[\w-]+|\b[A-Z][a-z]+(?:[A-Z][a-z]+)+\b/g) ?? [],
            ),
          ],
          source: 'run',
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
    const chunk = (
      suffix: string,
      title: string,
      lines: string[],
      keywords: string[],
      names: (string | undefined)[],
    ): KnowledgeChunk => ({
      address: `${address}#${suffix}`,
      content: lines.join('\n'),
      keywords: ['validate report', ...keywords],
      names: [...new Set(names.filter((name): name is string => !!name))],
      source: 'run',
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
        [],
        report.intentChanges.map(({ moduleId }) => moduleId),
      ),
    ];

    // Give each change, data loss, drift and failure a chunk of its own.
    report.intentChanges.forEach(({ moduleId, octoAction, reason, resourceId, terraformChanges }, i) => {
      const tfActions = terraformChanges.flatMap((change) => change.tfActions);
      const replaces = tfActions.includes('create') && tfActions.includes('delete');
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
          [octoAction, ...tfActions, ...(replaces ? ['replace'] : [])],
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
          ['data loss', 'loses data', 'delete', 'destroy'],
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
          ['drift', 'changed outside octo'],
          [moduleId, tfAddress],
        ),
      );
    });
    report.failures.forEach(({ message, moduleId }, i) => {
      chunks.push(
        chunk(`failure-${i + 1}`, `Not planned › ${moduleId ?? 'unknown'}`, [message], ['failed', 'error'], [moduleId]),
      );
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
}
