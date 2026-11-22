import { spawn } from 'node:child_process';
import type { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';

/**
 * One need: a request in our words, the same request reworded by someone else, and the addresses that answer it.
 * Each group of `answers` must be met by one of its addresses.
 */
export type MapEvalNeed = { answers: string[][]; id: string; request: string; reworded?: string };

/**
 * How the agent did on the needs: the share met, the addresses it picked that answer nothing, and each miss.
 */
export type MapEvalScore = { extraPerNeed: number; met: number; misses: string[]; requests: number };

/**
 * The map eval: an agent reads the map and picks what it would read for each need; the picks are scored against
 * the needs' answers.
 */
export class MapEval {
  /**
   * How many requests go to the agent in one prompt.
   */
  static readonly BATCH_SIZE = 50;

  /**
   * @param knowledge The docs octo-mcp ships, with their map.
   */
  constructor(
    private readonly knowledge: KnowledgeIndexService,
    private readonly options: { model: string },
  ) {}

  /**
   * The document an address belongs to: a page for its sections, a module for its schemas and members.
   */
  documentOf(address: string): string {
    const page = address.replace(/^https?:\/\/[^/]+/, '').split('#')[0];
    const { chunk } = this.knowledge.read(page);
    if (chunk?.collection !== 'Modules' || !chunk.division) {
      return page;
    }
    const family = chunk.division.split('/').pop()!;
    return page.replace(/\/[^/]+$/, `/${family}Module`);
  }

  /**
   * Every request's picks, each a list of addresses; a `search:` pick is answered by the index, as the tool would.
   */
  async pick(requests: Record<string, string>): Promise<Record<string, string[]>> {
    const ids = Object.keys(requests);
    const picks: Record<string, string[]> = {};
    for (let start = 0; start < ids.length; start += MapEval.BATCH_SIZE) {
      const batch = Object.fromEntries(ids.slice(start, start + MapEval.BATCH_SIZE).map((id) => [id, requests[id]]));
      Object.assign(picks, await this.ask(batch));
    }

    // Answer each search as `search` would, with its first three entries.
    return Object.fromEntries(
      Object.entries(picks).map(([id, entries]) => [
        id,
        entries.flatMap((entry) => {
          if (!entry.startsWith('search:')) {
            return [entry];
          }
          const [collection, ...words] = entry.slice('search:'.length).split(':');
          return (this.knowledge.lookup(collection.trim(), words.join(':').trim()) ?? [])
            .slice(0, 3)
            .map(({ address }) => address);
        }),
      ]),
    );
  }

  /**
   * The picks scored against the needs: a need is met when each of its groups is.
   */
  score(needs: MapEvalNeed[], picks: Record<string, string[]>): MapEvalScore {
    let met = 0;
    let extra = 0;
    let requests = 0;
    const misses: string[] = [];
    for (const need of needs) {
      const groups = need.answers.map((group) => group.map((address) => this.documentOf(address)));
      for (const id of [need.id, ...(need.reworded ? [`${need.id}~reworded`] : [])]) {
        requests++;
        const picked = [...new Set((picks[id] ?? []).map((address) => this.documentOf(address)))];
        if (groups.every((group) => group.some((address) => picked.includes(address)))) {
          met++;
        } else {
          misses.push(id);
        }
        extra += picked.filter((address) => !groups.flat().includes(address)).length;
      }
    }
    return { extraPerNeed: +(extra / requests).toFixed(2), met: +(met / requests).toFixed(3), misses, requests };
  }

  /**
   * One prompt to the agent: the map, then the requests; it answers with its picks as JSON.
   */
  private async ask(requests: Record<string, string>): Promise<Record<string, string[]>> {
    const pick = this.knowledge.map
      ? [
          'Below is a map of what you can read. For each request, pick what you would read first to answer it: at',
          'most 3 entries, the fewest that suffice. An entry is an address from the map, "map" when the map itself',
          'answers it, or "search: <collection>: <words>" to find the entries of a collection holding exact words.',
        ]
      : [
          'You can only search. For each request, write what you would search for first to answer it: at most 3',
          'entries, the fewest that suffice, each "search: <collection>: <words>", or "run:last" for the newest command.',
        ];
    const prompt = [
      'You are an AI agent helping a user with octo, an infrastructure-as-code tool.',
      ...pick,
      'Answer with JSON only: {"<request id>": ["<entry>", ...], ...}.',
      '',
      this.knowledge.map,
      '',
      'REQUESTS',
      JSON.stringify(requests),
    ].join('\n');

    const output = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        'claude',
        ['--print', '--model', this.options.model, '--no-session-persistence', '--tools', ''],
        {
          stdio: ['pipe', 'pipe', 'inherit'],
        },
      );
      let stdout = '';
      child.stdout.on('data', (data: Buffer) => (stdout += data.toString()));
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve(stdout) : reject(new Error(`claude exited with ${code}!`))));
      child.stdin.end(prompt);
    });
    return JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1)) as Record<string, string[]>;
  }
}
