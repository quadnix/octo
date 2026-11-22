import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { KnowledgeIndex } from './knowledge/knowledge-index.js';
import { ModuleKnowledge } from './knowledge/module-knowledge.js';
import {
  FinishSignInTool,
  type IOctoTool,
  IndexModulesTool,
  type OctoToolContext,
  ReadTool,
  RunOctoTool,
  SearchTool,
  ShowGraphTool,
  SignInTool,
  SignOutTool,
  StatusTool,
} from './tools/index.js';

/**
 * The MCP server an agent runs to work with octo: it tells the agent how to work, and registers every tool.
 */
export class OctoMcpServer {
  static readonly INSTRUCTIONS = [
    'Octo turns the intent in octo.yaml into Terraform and applies it. Work with it this way.',
    '1. Start with `status` for the project.',
    '2. Answer about octo only from its docs, never from memory: `read` `map` once, then `search` the collections ' +
      'the task needs and read the entries that answer it. ' +
      'On an upgrade, read the changelog of every version in between and follow its steps.',
    "3. Design before you build. Learn the app's needs from its code; ask the user only what code cannot say: " +
      'where their users are, the load, the budget, where data must stay, which environments. For each need, ' +
      "read the candidate modules' Limit, Cost, Replaces, Downtime and Loses data. Propose one architecture, " +
      'not a menu: each model and its module, why, a monthly cost with the traffic it assumes, and which later ' +
      "change would replace a resource or lose data. Prefer a shape that fits where the app is heading, and octo's " +
      'modules over your own.',
    '4. Before writing a module into octo.yaml, or code for one, read its `…ModuleSchema` inputs in the SDK ' +
      'reference. Never guess an input. To start from nothing, read the installation page, make sure ' +
      '`status` finds Terraform, Terragrunt and AWS credentials, then call `run_octo` with `create-app` in ' +
      'the directory the project goes into. To write a module of your own, read the building-modules pages, ' +
      'scaffold it with `run_octo` and its `create-*` commands, then fill it in.',
    '5. A run is `generate`, `validate`, `lock`, `apply`, then `commit`. Run each with `run_octo`, which runs ' +
      'the installed CLI signed in. Change infrastructure only through octo.yaml and the CLI; never edit the ' +
      'state directory or the Terraform octo generates.',
    '6. Before `apply`, `read` `run:last` with `projectDirectory`. Never add `--allowDestroy` on your own: show ' +
      "the user each DELETE and REPLACE, its cause, what it loses, and whether the limit is the cloud's or " +
      "octo's, and ask.",
    '7. After a failure, `read` `run:last` first; `search` the docs only when an error and its next step do not ' +
      'say what to do.',
    '8. Every call to Octo costs the organization credits: call `status` once per question, never in a loop.',
  ].join('\n');

  /**
   * The server, to connect to a transport.
   */
  readonly mcpServer: McpServer;

  /**
   * @param version The version of `@quadnix/octo-mcp`, which `create-app` installs the CLI at.
   * @param knowledge The docs the server ships.
   */
  constructor(version: string, knowledge: KnowledgeIndex) {
    this.mcpServer = new McpServer({ name: 'octo', version }, { instructions: OctoMcpServer.INSTRUCTIONS });
    const context: OctoToolContext = { knowledge, modules: new ModuleKnowledge(), server: this.mcpServer, version };

    // Register every tool.
    const tools: IOctoTool[] = [
      new StatusTool(context),
      new SearchTool(context),
      new ReadTool(context),
      new IndexModulesTool(context),
      new RunOctoTool(context),
      new ShowGraphTool(),
      new SignInTool(context),
      new FinishSignInTool(context),
      new SignOutTool(),
    ];
    for (const tool of tools) {
      this.mcpServer.registerTool(
        tool.name,
        {
          annotations: tool.annotations,
          description: tool.description,
          inputSchema: tool.inputSchema,
          outputSchema: tool.outputSchema,
        },
        (input) => tool.handle(input),
      );
    }
  }
}
