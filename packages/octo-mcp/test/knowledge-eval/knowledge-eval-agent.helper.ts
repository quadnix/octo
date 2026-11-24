import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { JourneyTranscriptHelper } from '../journeys/journey-transcript.helper.js';
import { KnowledgeEvalServerHelper } from './knowledge-eval-server.helper.js';
import { KnowledgeEvalHelper, type KnowledgeEvalTranscript } from './knowledge-eval.helper.js';

/**
 * Asks a real agent one request: `claude -p` on the user's own sign-in, with only the instructions the server and the
 * prompt hold, with no tool but octo-mcp's `search` and `read`, served from this process, and both maps in its prompt.
 * It is the eval's only paid part.
 */
export class KnowledgeEvalAgentHelper {
  /**
   * The session's whole system prompt, in place of Claude Code's own, which holds nothing the eval needs and costs
   * most of a session.
   */
  static readonly SYSTEM_PROMPT = 'You are an AI agent helping a user with octo.';

  /**
   * The longest one request may take before its session is stopped.
   */
  static readonly TIMEOUT_MS = 5 * 60 * 1000;

  /**
   * @param docs The docs octo-mcp ships.
   * @param options The model, the budget of one session, the project's map, and the version the server says it is.
   */
  constructor(
    private readonly docs: KnowledgeIndexService,
    private readonly options: { maxBudgetDollars: number; model: string; projectMap: string; version: string },
  ) {}

  /**
   * The transcript of the agent finding and reading what answers `request`, the wording at `id`. Throws when the API
   * refuses the session, since a refused session says nothing of the knowledge.
   */
  async ask(id: string, request: string): Promise<KnowledgeEvalTranscript> {
    const server = new KnowledgeEvalServerHelper(this.docs, this.options.version);
    const url = await server.start();
    const workDirectory = mkdtempSync(join(tmpdir(), 'octo-knowledge-eval-'));
    try {
      const transcript = new JourneyTranscriptHelper(await this.runSession(workDirectory, url, this.prompt(request)));
      if (transcript.apiError) {
        throw new Error(`The API refused "${id}": ${transcript.apiError}!`);
      }
      return {
        calls: server.calls,
        costDollars: transcript.usage.costDollars,
        finished: transcript.finished,
        id,
        request,
      };
    } finally {
      await server.close();
      rmSync(workDirectory, { force: true, recursive: true });
    }
  }

  /**
   * What the agent is asked: find and read what answers the request, in the project, with both maps.
   */
  private prompt(request: string): string {
    return [
      `You are an AI agent helping a user with octo. Their project is in ${KnowledgeEvalHelper.PROJECT_DIRECTORY}.`,
      'Only the octo tools `search` and `read` are available here. Find and read the entries that answer the',
      "user's request below, then stop: do not carry the request out.",
      '',
      this.docs.map,
      '',
      `With projectDirectory ${KnowledgeEvalHelper.PROJECT_DIRECTORY}:`,
      this.options.projectMap,
      '',
      'REQUEST',
      request,
    ].join('\n');
  }

  /**
   * The stream-json transcript of one session, with the eval's server its only MCP server and no built-in tool.
   */
  private runSession(workDirectory: string, url: string, prompt: string): Promise<string> {
    const args = [
      '--print',
      prompt,
      '--mcp-config',
      JSON.stringify({ mcpServers: { octo: { type: 'http', url } } }),
      '--strict-mcp-config',
      '--setting-sources',
      'project',
      '--tools',
      '',
      '--system-prompt',
      KnowledgeEvalAgentHelper.SYSTEM_PROMPT,
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      this.options.model,
      '--permission-mode',
      'bypassPermissions',
      '--no-session-persistence',
      // eslint-disable-next-line spellcheck/spell-checker
      '--max-budget-usd',
      String(this.options.maxBudgetDollars),
    ];
    return new Promise((resolveSession) => {
      const child = spawn('claude', args, { cwd: workDirectory, stdio: ['ignore', 'pipe', 'inherit'] });
      const timer = setTimeout(() => child.kill('SIGTERM'), KnowledgeEvalAgentHelper.TIMEOUT_MS);
      let output = '';
      child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
      child.on('close', () => {
        clearTimeout(timer);
        resolveSession(output);
      });
    });
  }
}
