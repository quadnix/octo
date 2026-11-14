import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { KnowledgeIndex } from './knowledge/knowledge-index.js';
import {
  FinishSignInTool,
  type IOctoTool,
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
    'Octo turns the intent written in octo.yaml into Terraform, and applies it. Work with it this way.',
    '1. Start with `status` for the project. It names the installed @quadnix packages and their versions, ' +
      'whether they match the version these docs describe, the Terraform and Terragrunt binaries, the state ' +
      'provider, and whether you are signed in.',
    '2. Before answering anything about octo, call `search`, then `read` on only the addresses a ' +
      'task needs. Trust them over what you remember. A link in a page is an address `read` reads. When ' +
      'the user upgrades, read the changelog for every version in between, and follow its upgrade steps.',
    '3. Design before you build. Learn what the app needs from its code first: its entry points, the data it ' +
      'keeps, the calls it makes; ask the user only what code cannot say: where their users are, the load ' +
      'they expect, how much the bill matters, where data must stay, which environments they need. For each ' +
      "need, `search` the modules and read each candidate's facts: its Limit, Cost, Replaces, Downtime and " +
      'Loses data. Then propose one architecture, not a menu: the models and the module behind each, why, a ' +
      'monthly cost range with the traffic it assumes, and which later change would replace a resource or ' +
      "lose data. Prefer a shape that already fits where the app is heading, and octo's tested modules over " +
      'a module of your own, which you write only for a need none covers.',
    '4. Before writing a module into octo.yaml, or code for one, read its `…ModuleSchema` inputs in the SDK ' +
      'reference. Never guess an input. To start from nothing, read the installation page, make sure ' +
      '`status` finds Terraform, Terragrunt and AWS credentials, then call `run_octo` with `create-app` in ' +
      'the directory the project goes into. To write a module of your own, read the building-modules pages, ' +
      'scaffold it with `run_octo` and its `create-*` commands, then fill it in.',
    '5. A run is `generate`, `validate`, `lock`, `apply`, then `commit`. Run each with `run_octo`, which runs ' +
      'the installed CLI signed in. Change infrastructure only through octo.yaml and the CLI; never edit the ' +
      'state directory or the Terraform octo generates. With each module you add or change, write its ' +
      "`moduleIntent`: why it exists in this shape, in the user's terms.",
    '6. Read the whole `validate` report before `apply`: `read` `run:last` with `projectDirectory`, then a ' +
      "change's own address for the fields it changes. " +
      'Never add `--allowDestroy` on your own: show the user every DELETE and REPLACE the report lists, what ' +
      "caused it, what it loses, and whether the limit is the cloud's or octo's (the module's Replaces fact " +
      'says), and ask. `run_octo` asks the user itself where it can.',
    '7. When a command fails, `read` the address `run:last` with `projectDirectory` first: it shows the errors ' +
      'octo recorded and every error Terraform printed, by module. ' +
      'Only when an error and its next step do not say what to do, `search` the docs for it, then `read` a ' +
      "module's full Terraform output. To learn why part of the app is the way it is, `search` the " +
      "project: each commit's model graph holds every module's intent.",
    '8. Remote state needs Octo sign-in. Call `sign_in`, give the user the link and the code, and call ' +
      '`finish_sign_in` once they say they approved it.',
    '9. Every call to Octo costs the organization credits. Call `status` once per question, never in a loop.',
    '10. To show the user the infrastructure graph, call `show_graph`.',
  ].join('\n');

  /**
   * The server, to connect to a transport.
   */
  readonly mcpServer: McpServer;

  constructor(version: string, knowledge: KnowledgeIndex) {
    this.mcpServer = new McpServer({ name: 'octo', version }, { instructions: OctoMcpServer.INSTRUCTIONS });
    const context: OctoToolContext = { knowledge, server: this.mcpServer, version };

    // Register every tool.
    const tools: IOctoTool[] = [
      new StatusTool(context),
      new SearchTool(context),
      new ReadTool(context),
      new RunOctoTool(context),
      new ShowGraphTool(),
      new SignInTool(context),
      new FinishSignInTool(context),
      new SignOutTool(),
    ];
    for (const tool of tools) {
      this.mcpServer.registerTool(
        tool.name,
        { description: tool.description, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema },
        (input) => tool.handle(input),
      );
    }
  }
}
