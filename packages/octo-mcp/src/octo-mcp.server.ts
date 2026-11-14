import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { KnowledgeIndex } from './knowledge/knowledge-index.js';
import {
  ExplainLastRunTool,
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
    '3. Before writing a module into octo.yaml, or code for one, search for it and read its `…ModuleSchema` ' +
      'inputs in the API reference. Never guess an input. To start from nothing, read the installation page, ' +
      'make sure `status` finds Terraform, Terragrunt and AWS credentials, then call `run_octo` with ' +
      '`create-app` in the directory the project goes into. To write a module of your own, read the ' +
      'building-modules pages, scaffold it with `run_octo` and its `create-*` commands, then fill it in.',
    '4. A run is `generate`, `validate`, `lock`, `apply`, then `commit`. Run each with `run_octo`, which runs ' +
      'the installed CLI signed in. Change infrastructure only through octo.yaml and the CLI; never edit the ' +
      'state directory or the Terraform octo generates. With each module you add or change, write its ' +
      "`moduleIntent`: why it exists in this shape, in the user's terms.",
    '5. Read the whole `validate` report before `apply`. Never add `--allowDestroy` on your own: show the ' +
      'user every DELETE and REPLACE the report lists, and ask. `run_octo` asks the user itself where it can.',
    '6. When a command fails, call `explain_last_run` first: it shows every error Terraform printed, by module. ' +
      "Then `search` the docs for the error message, and `read` a module's full Terraform output only when " +
      'its error does not explain the failure. To learn why part of the app is the way it is, `search` the ' +
      "project: each commit's model graph holds every module's intent.",
    '7. Remote state needs Octo sign-in. Call `sign_in`, give the user the link and the code, and call ' +
      '`finish_sign_in` once they say they approved it.',
    '8. Every call to Octo costs the organization credits. Call `status` and `explain_last_run` once per ' +
      'question, never in a loop.',
    '9. To show the user the infrastructure graph, call `show_graph`.',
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
      new ExplainLastRunTool(),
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
