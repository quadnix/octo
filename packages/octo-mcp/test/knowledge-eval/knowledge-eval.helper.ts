import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../src/knowledge/module-knowledge/module-knowledge.service.js';
import { ProjectKnowledgeUtility } from '../../src/knowledge/project-knowledge/project-knowledge.utility.js';

/**
 * One request: what a user asks in our words, optionally the same request reworded by someone else, and the entries
 * that answer it. Each group of `answers` must be met by a read of one of its addresses.
 */
export type KnowledgeEvalRequest = { answers: string[][]; id: string; request: string; reworded?: string };

/**
 * Every request, by where it came from: at least one per collection of the docs and of the project, one per task a
 * guide teaches, and the requests real users asked.
 */
export type KnowledgeEvalRequestSet = {
  collections: KnowledgeEvalRequest[];
  guides: KnowledgeEvalRequest[];
  users: KnowledgeEvalRequest[];
};

/**
 * One call the agent made, with what it found: a `search` with the addresses it listed, or none for a collection
 * that does not exist, and a `read` with the address it read, or none when nothing is there.
 */
export type KnowledgeEvalCall =
  | { collection: string; found?: string[]; projectDirectory?: string; tool: 'search'; words?: string }
  | { address: string; projectDirectory?: string; read?: string; tool: 'read' };

/**
 * One wording of one request as the agent worked it: its id (`<request id>` or `<request id>~reworded`), every call
 * it made in order, whether its session ended on its own, and what the session cost.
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
 * The knowledge eval: for each request, an agent with the server's instructions, both maps and its `search` and
 * `read` looks up and reads entries; what it read is scored against the request's answers, with no model.
 */
export class KnowledgeEvalHelper {
  static readonly EVAL_DIRECTORY = dirname(fileURLToPath(import.meta.url));

  /**
   * The project every request is asked in: a LocalStack history `record-project.ts` recorded.
   */
  static readonly PROJECT_DIRECTORY = join(KnowledgeEvalHelper.EVAL_DIRECTORY, 'project');

  static readonly REQUESTS_PATH = join(KnowledgeEvalHelper.EVAL_DIRECTORY, 'requests.json');

  /**
   * @param docs The docs octo-mcp ships.
   */
  constructor(private readonly docs: KnowledgeIndexService) {}

  /**
   * The request set as `requests.json` holds it.
   */
  static readRequests(): KnowledgeEvalRequestSet {
    return JSON.parse(readFileSync(this.REQUESTS_PATH, 'utf8')) as KnowledgeEvalRequestSet;
  }

  /**
   * Every wording of every request, by id: `<request id>` for the request, `<request id>~reworded` for its rewording.
   */
  static wordings(requestSet: KnowledgeEvalRequestSet): Map<string, { answers: string[][]; request: string }> {
    const wordings = new Map<string, { answers: string[][]; request: string }>();
    for (const { answers, id, request, reworded } of Object.values(requestSet).flat()) {
      wordings.set(id, { answers, request });
      if (reworded) {
        wordings.set(`${id}~reworded`, { answers, request: reworded });
      }
    }
    return wordings;
  }

  /**
   * What makes the request set unfit to measure with: two requests sharing an id, an answer address that is in
   * neither the docs nor the project, and a collection of either that no request is answered in.
   */
  async check(requestSet: KnowledgeEvalRequestSet): Promise<string[]> {
    const requests = Object.values(requestSet).flat();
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
    const answered = new Set(
      [...locations.values()].flatMap((location) => (location ? [`${location.knowledge}:${location.collection}`] : [])),
    );
    const project = await this.readProject();
    for (const [knowledge, index] of [
      ['docs', this.docs],
      ['project', project],
    ] as const) {
      for (const { name } of index.collections.filter(({ name }) => !answered.has(`${knowledge}:${name}`))) {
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
  async score(
    requestSet: KnowledgeEvalRequestSet,
    transcripts: KnowledgeEvalTranscript[],
  ): Promise<KnowledgeEvalScore> {
    const wordings = KnowledgeEvalHelper.wordings(requestSet);
    const byId = new Map(transcripts.map((transcript) => [transcript.id, transcript]));
    const locations = await this.locate([...wordings.values()].flatMap(({ answers }) => answers.flat()));
    const score: KnowledgeEvalScore = {
      collections: { docs: {}, project: {} },
      met: 0,
      notAsked: [...wordings.keys()].filter((id) => !byId.has(id)),
      requests: 0,
      results: [],
    };

    // Score each wording a transcript holds.
    for (const [id, { answers }] of wordings) {
      const transcript = byId.get(id);
      if (!transcript) {
        continue;
      }
      const result = this.scoreTranscript(transcript, answers);
      score.results.push(result);

      // Count it in every collection its answers are in.
      const collections = new Set(
        answers.flat().flatMap((address) => {
          const location = locations.get(address);
          return location ? [`${location.knowledge}:${location.collection}`] : [];
        }),
      );
      for (const key of collections) {
        const [knowledge, collection] = key.split(/:(.*)/) as [KnowledgeEvalLocation['knowledge'], string];
        const share = (score.collections[knowledge][collection] ??= { met: 0, requests: 0 });
        share.met += result.met ? 1 : 0;
        share.requests++;
      }
    }

    // Turn counts into shares.
    for (const shares of Object.values(score.collections)) {
      for (const share of Object.values(shares)) {
        share.met = Number((share.met / share.requests).toFixed(3));
      }
    }
    score.requests = score.results.length;
    score.met =
      score.requests === 0 ? 0 : Number((score.results.filter(({ met }) => met).length / score.requests).toFixed(3));
    return score;
  }

  /**
   * The project's knowledge as the server reads it, with the archive `address` names, before its code is indexed.
   */
  private async readProject(address?: string): Promise<KnowledgeIndexService> {
    return (await ProjectKnowledgeUtility.readIndex(KnowledgeEvalHelper.PROJECT_DIRECTORY, new ModuleKnowledgeService(), {
      address,
    }))!;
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
