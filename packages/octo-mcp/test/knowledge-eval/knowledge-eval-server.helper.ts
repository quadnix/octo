import { randomUUID } from 'node:crypto';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { KnowledgeIndexService } from '../../src/knowledge/knowledge-index/knowledge-index.service.js';
import { ModuleKnowledgeService } from '../../src/knowledge/module-knowledge/module-knowledge.service.js';
import { OctoMcpServer } from '../../src/octo-mcp.server.js';
import { type IOctoTool, ReadTool, SearchTool } from '../../src/tools/index.js';
import type { KnowledgeEvalCall } from './knowledge-eval.helper.js';

/**
 * octo-mcp's `search` and `read`, with the server's instructions, served over HTTP from this process to one agent
 * session, recording every call and what it found.
 */
export class KnowledgeEvalServerHelper {
  /**
   * Every call the session made, in order.
   */
  readonly calls: KnowledgeEvalCall[] = [];

  private httpServer?: Server;

  private readonly mcpServer: McpServer;

  /**
   * @param docs The docs octo-mcp ships.
   * @param version The version the server says it is.
   */
  constructor(docs: KnowledgeIndexService, version: string) {
    this.mcpServer = new McpServer({ name: 'octo', version }, { instructions: OctoMcpServer.INSTRUCTIONS });
    const context = { knowledge: docs, modules: new ModuleKnowledgeService(), server: this.mcpServer, version };

    // Register the two tools, recording each call.
    const tools: IOctoTool[] = [new SearchTool(context), new ReadTool(context)];
    for (const tool of tools) {
      this.mcpServer.registerTool(
        tool.name,
        {
          annotations: tool.annotations,
          description: tool.description,
          inputSchema: tool.inputSchema,
        },
        async (input) => {
          const result = await tool.handle(input);
          this.calls.push(KnowledgeEvalServerHelper.record(tool.name, input, result));
          return result;
        },
      );
    }
  }

  /**
   * One call as the transcript keeps it: its input, and the addresses it listed or read.
   */
  private static record(name: string, input: { [key: string]: unknown }, result: CallToolResult): KnowledgeEvalCall {
    const { address, collection, projectDirectory, words } = input as {
      address?: string;
      collection?: string;
      projectDirectory?: string;
      words?: string;
    };
    if (result.isError) {
      return name === 'search'
        ? { collection: collection!, projectDirectory, tool: name, words }
        : { address: address!, projectDirectory, tool: 'read' };
    }

    // Take the addresses from the text: a search lists one per `- <address> — <title>` line before its note, and a
    // read names the address it resolved on the second line.
    const [{ text }] = result.content as { text: string; type: 'text' }[];
    const lines = text.split('\n');
    if (name === 'search') {
      const noteStart = lines.indexOf('');
      const listed = noteStart < 0 ? lines : lines.slice(0, noteStart);
      return {
        collection: collection!,
        found: listed.filter((line) => line.startsWith('- ')).map((line) => line.slice(2).split(' — ')[0]),
        projectDirectory,
        tool: name,
        words,
      };
    }
    return {
      address: address!,
      projectDirectory,
      read: address === 'map' ? 'map' : lines[2].slice(1, -1),
      tool: 'read',
    };
  }

  /**
   * Stops serving.
   */
  async close(): Promise<void> {
    await new Promise((resolve) => this.httpServer?.close(resolve));
    await this.mcpServer.close();
  }

  /**
   * Starts serving on a free local port, and gives the URL an MCP client connects to.
   */
  async start(): Promise<string> {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: (): string => randomUUID() });
    await this.mcpServer.connect(transport);
    this.httpServer = createServer((request, response): void => void transport.handleRequest(request, response));
    await new Promise<void>((resolve) => this.httpServer!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.httpServer.address() as AddressInfo).port}/mcp`;
  }
}
