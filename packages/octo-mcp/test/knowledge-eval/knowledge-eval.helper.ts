import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../src/knowledge/module-knowledge/module-knowledge.service.js';
import { ProjectKnowledgeUtility } from '../../src/knowledge/project-knowledge/project-knowledge.utility.js';

/**
 * One request: what a user asks in our words, optionally the same request in a user's words, and the entries that
 * answer it. Each group of `answers` must be met by a read of one of its addresses. The agent is asked it once, in
 * the user's words when the request has them, else in ours.
 */
export type KnowledgeEvalRequest = { answers: string[][]; id: string; request: string; reworded?: string };

/**
 * One call the agent made, with what it found: a `search` with the addresses it listed, or none for a collection
 * that does not exist, and a `read` with the address it read, or none when nothing is there.
 */
export type KnowledgeEvalCall =
  | { collection: string; found?: string[]; projectDirectory?: string; tool: 'search'; words?: string }
  | { address: string; projectDirectory?: string; read?: string; tool: 'read' };

/**
 * One request as the agent worked it: its id (`<request id>~reworded` when asked in its rewording, else
 * `<request id>`), every call it made in order, whether its session ended on its own, and what the session cost.
 */
export type KnowledgeEvalTranscript = {
  calls: KnowledgeEvalCall[];
  costDollars: number;
  finished: boolean;
  id: string;
  request: string;
};

/**
 * Which knowledge an entry is in, `docs` or `project`, and its collection there.
 */
export type KnowledgeEvalLocation = { collection: string; knowledge: 'docs' | 'project' };

/**
 * How one wording did: whether it read an address of every answer group, the searches it made, what it read, and the
 * reads that answer nothing.
 */
export type KnowledgeEvalResult = {
  extraReads: string[];
  id: string;
  met: boolean;
  reads: string[];
  searches: { collection: string; words: string }[];
};

/**
 * The share of wordings met, with each wording's result, the share met per collection its answers are in, and the
 * wordings no transcript holds.
 */
export type KnowledgeEvalScore = {
  collections: { [knowledge in KnowledgeEvalLocation['knowledge']]: { [collection: string]: KnowledgeEvalShare } };
  met: number;
  notAsked: string[];
  requests: number;
  results: KnowledgeEvalResult[];
};

/**
 * How many wordings were scored, and the share of them met.
 */
export type KnowledgeEvalShare = { met: number; requests: number };

/**
 * The knowledge eval: for each request, in its rewording when it has one, an agent with the server's instructions,
 * both maps and only `search` and `read` looks up and reads entries; what it read is scored against the request's
 * answers, with no model. A miss is read for its cause: an unclear instruction, an unclear tool, or a bug.
 */
export class KnowledgeEvalHelper {
  static readonly EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));

  /**
   * The project every request is asked in: a LocalStack history `record-project.ts` recorded.
   */
  static readonly PROJECT_DIRECTORY = join(KnowledgeEvalHelper.EVAL_DIRECTORY, 'project');

  static readonly REQUESTS_PATH = join(KnowledgeEvalHelper.EVAL_DIRECTORY, 'requests.json');

  /**
   * The project's code, indexed once, the way `index_modules` does it, before the first time the project is read.
   * The eval serves only `search` and `read`, so this stands in for the agent calling `index_modules`.
   */
  readonly modules = new ModuleKnowledgeService();

  private projectIndexed = false;

  /**
   * @param docs The docs octo-mcp ships.
   */
  constructor(private readonly docs: KnowledgeIndexService) {}

  /**
   * The collections `addresses` are in, by the knowledge they are in, as `locations` places them.
   */
  static collectionsOf(
    addresses: Iterable<string>,
    locations: Map<string, KnowledgeEvalLocation | undefined>,
  ): { [knowledge in KnowledgeEvalLocation['knowledge']]: Set<string> } {
    const collections = { docs: new Set<string>(), project: new Set<string>() };
    for (const address of addresses) {
      const location = locations.get(address);
      if (location) {
        collections[location.knowledge].add(location.collection);
      }
    }
    return collections;
  }

  /**
   * Every request `requests.json` holds. The file lists them by where they came from: at least one per collection of
   * the docs and of the project, one per task a guide teaches, and the requests real users asked.
   */
  static readRequests(): KnowledgeEvalRequest[] {
    const lists = JSON.parse(readFileSync(this.REQUESTS_PATH, 'utf8')) as { [list: string]: KnowledgeEvalRequest[] };
    return Object.values(lists).flat();
  }

  /**
   * The one wording each request is asked in, by id: its rewording at `<request id>~reworded` when it has one, else
   * our words at `<request id>`.
   */
  static wordings(requests: KnowledgeEvalRequest[]): Map<string, { answers: string[][]; request: string }> {
    const wordings = new Map<string, { answers: string[][]; request: string }>();
    for (const { answers, id, request, reworded } of requests) {
      if (reworded) {
        wordings.set(`${id}~reworded`, { answers, request: reworded });
      } else {
        wordings.set(id, { answers, request });
      }
    }
    return wordings;
  }

  /**
   * What makes the request set unfit to measure with: two requests sharing an id, an answer address that is in
   * neither the docs nor the project, and a collection of either that no request is answered in.
   */
  async check(requests: KnowledgeEvalRequest[]): Promise<string[]> {
    const problems: string[] = [];

    // Refuse two requests at one id.
    const ids = requests.map(({ id }) => id);
    for (const id of new Set(ids.filter((id, index) => ids.indexOf(id) !== index))) {
      problems.push(`Request "${id}" is in the set more than once!`);
    }

    // Refuse an answer that is nowhere.
    const locations = await this.locate(requests.flatMap(({ answers }) => answers.flat()));
    for (const { answers, id } of requests) {
      for (const address of answers.flat().filter((address) => !locations.get(address))) {
        problems.push(`Request "${id}" is answered at "${address}", which holds no entry!`);
      }
    }

    // Refuse a collection no request is answered in.
    const answered = KnowledgeEvalHelper.collectionsOf(locations.keys(), locations);
    const project = await this.readProject();
    for (const [knowledge, index] of [
      ['docs', this.docs],
      ['project', project],
    ] as const) {
      for (const { name } of index.collections.filter(({ name }) => !answered[knowledge].has(name))) {
        problems.push(`No request is answered in the ${knowledge} collection "${name}"!`);
      }
    }
    return problems;
  }

  /**
   * Where each address is: in the docs, in the project, read with the archive it names, or `undefined` when in
   * neither.
   */
  async locate(addresses: string[]): Promise<Map<string, KnowledgeEvalLocation | undefined>> {
    const locations = new Map<string, KnowledgeEvalLocation | undefined>();
    for (const address of new Set(addresses)) {
      const docsChunk = this.docs.read(address).chunk;
      const projectChunk = docsChunk ? undefined : (await this.readProject(address)).read(address).chunk;
      locations.set(
        address,
        docsChunk
          ? { collection: docsChunk.collection, knowledge: 'docs' }
          : projectChunk
            ? { collection: projectChunk.collection, knowledge: 'project' }
            : undefined,
      );
    }
    return locations;
  }

  /**
   * Recorded transcripts as if their searches were made against the docs as they are now, with no model: each
   * recorded search is looked up again, and the addresses it finds now count as read, together with the addresses
   * the session read. A wording is then met when every answer group has an address among them. This is an upper
   * bound on what the session would read, since a search finding an address does not read it; use it to check a docs
   * fix between paid runs.
   */
  async replay(transcripts: KnowledgeEvalTranscript[]): Promise<KnowledgeEvalTranscript[]> {
    const project = await this.readProject();
    return transcripts.map((transcript) => {
      const calls: KnowledgeEvalCall[] = [];
      for (const call of transcript.calls) {
        if (call.tool === 'read') {
          calls.push(call);
          continue;
        }
        const found = (call.projectDirectory ? project : this.docs)
          .lookup(call.collection, call.words)
          ?.map(({ address }) => address);
        calls.push({ ...call, found });
        for (const address of found ?? []) {
          calls.push({ address, projectDirectory: call.projectDirectory, read: address, tool: 'read' });
        }
      }
      return { ...transcript, calls };
    });
  }

  /**
   * The transcripts scored against the request set as it is now: a wording is met when it read an address of every
   * answer group. A transcript of a wording the set no longer holds is left out; a wording with no transcript is
   * listed as not asked.
   */
  async score(requests: KnowledgeEvalRequest[], transcripts: KnowledgeEvalTranscript[]): Promise<KnowledgeEvalScore> {
    const wordings = KnowledgeEvalHelper.wordings(requests);
    const byId = new Map(transcripts.map((transcript) => [transcript.id, transcript]));
    const locations = await this.locate([...wordings.values()].flatMap(({ answers }) => answers.flat()));

    // Score each wording a transcript holds.
    const results: KnowledgeEvalResult[] = [];
    const collections: KnowledgeEvalScore['collections'] = { docs: {}, project: {} };
    for (const [id, { answers }] of wordings) {
      const transcript = byId.get(id);
      if (!transcript) {
        continue;
      }
      const result = this.scoreTranscript(transcript, answers);
      results.push(result);
      this.countInCollections(collections, KnowledgeEvalHelper.collectionsOf(answers.flat(), locations), result.met);
    }

    // Turn counts into shares.
    for (const shares of Object.values(collections)) {
      for (const share of Object.values(shares)) {
        share.met = Number((share.met / share.requests).toFixed(3));
      }
    }
    return {
      collections,
      met: results.length === 0 ? 0 : Number((results.filter(({ met }) => met).length / results.length).toFixed(3)),
      notAsked: [...wordings.keys()].filter((id) => !byId.has(id)),
      requests: results.length,
      results,
    };
  }

  /**
   * Counts one scored wording in each of the `touched` collections of `collections`, as met or not.
   */
  private countInCollections(
    collections: KnowledgeEvalScore['collections'],
    touched: ReturnType<typeof KnowledgeEvalHelper.collectionsOf>,
    met: boolean,
  ): void {
    for (const knowledge of ['docs', 'project'] as const) {
      for (const collection of touched[knowledge]) {
        const share = (collections[knowledge][collection] ??= { met: 0, requests: 0 });
        share.met += met ? 1 : 0;
        share.requests++;
      }
    }
  }

  /**
   * The project's knowledge as the server reads it, with its code indexed and the archive `address` names.
   */
  private async readProject(address?: string): Promise<KnowledgeIndexService> {
    if (!this.projectIndexed) {
      await this.modules.index(KnowledgeEvalHelper.PROJECT_DIRECTORY);
      this.projectIndexed = true;
    }
    return (await ProjectKnowledgeUtility.readIndex(KnowledgeEvalHelper.PROJECT_DIRECTORY, this.modules, { address }))!;
  }

  /**
   * One transcript against the answers of its wording.
   */
  private scoreTranscript(transcript: KnowledgeEvalTranscript, answers: string[][]): KnowledgeEvalResult {
    const searches = transcript.calls.flatMap((call) =>
      call.tool === 'search' ? [{ collection: call.collection, words: call.words ?? '' }] : [],
    );
    const reads = transcript.calls.flatMap((call) =>
      call.tool === 'read' && call.read && call.read !== 'map' ? [call.read] : [],
    );
    return {
      extraReads: [...new Set(reads.filter((address) => !answers.flat().includes(address)))],
      id: transcript.id,
      met: answers.every((group) => group.some((address) => reads.includes(address))),
      reads,
      searches,
    };
  }
}
