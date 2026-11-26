import { spawn } from 'node:child_process';

/**
 * Runs the programs the journeys and the knowledge eval start: `claude` and the octo CLI.
 */
export class ProcessUtility {
  /**
   * The session's whole system prompt, in place of Claude Code's own, which holds nothing the sessions need and costs
   * most of a session.
   */
  static readonly SYSTEM_PROMPT = 'You are an AI agent helping a user with octo.';

  /**
   * The arguments of one headless `claude -p` session on the user's own sign-in, with only `mcpServers` as MCP servers
   * and only `tools` as built-in tools, answering `prompt` as `systemPrompt` frames it, as `stream-json` lines. Without
   * `systemPrompt`, Claude Code's own applies.
   */
  static claudeArguments(options: {
    maxBudgetDollars: number;
    mcpServers: { [name: string]: object };
    model: string;
    prompt: string;
    systemPrompt?: string;
    tools: string;
  }): string[] {
    return [
      '--print',
      options.prompt,
      '--mcp-config',
      JSON.stringify({ mcpServers: options.mcpServers }),
      '--strict-mcp-config',
      '--setting-sources',
      'project',
      '--tools',
      options.tools,
      ...(options.systemPrompt === undefined ? [] : ['--system-prompt', options.systemPrompt]),
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      options.model,
      '--permission-mode',
      'bypassPermissions',
      '--no-session-persistence',
      // eslint-disable-next-line spellcheck/spell-checker
      '--max-budget-usd',
      String(options.maxBudgetDollars),
    ];
  }

  /**
   * Runs `file` to its end, keeping what it prints whole; with `timeoutMs`, stops it with SIGTERM after that long.
   * With `inheritStderr`, its stderr goes to this process's stderr instead.
   */
  static run(
    file: string,
    args: string[],
    options: { cwd: string; env?: NodeJS.ProcessEnv; inheritStderr?: boolean; timeoutMs?: number },
  ): Promise<{ exitCode: number | null; stderr: string; stdout: string }> {
    return new Promise((resolveRun) => {
      const child = spawn(file, args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ['ignore', 'pipe', options.inheritStderr ? 'inherit' : 'pipe'],
      });
      const timer = options.timeoutMs ? setTimeout(() => child.kill('SIGTERM'), options.timeoutMs) : undefined;
      let stderr = '';
      let stdout = '';
      child.stdout?.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
      child.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
      child.on('close', (exitCode) => {
        clearTimeout(timer);
        resolveRun({ exitCode, stderr, stdout });
      });
    });
  }
}
