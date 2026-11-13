import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ExplainLastRunTool,
  FinishSignInTool,
  type IOctoTool,
  type OctoToolContext,
  ReadDocsTool,
  RunOctoTool,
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
    '2. Before answering anything about octo, call `read_docs` for the index, and open only the files a task ' +
      'needs. Trust them over what you remember. When the user upgrades, read the changelog page for every ' +
      'version in between, and follow its upgrade steps.',
    '3. Before writing a module into octo.yaml, or code for one, open `api/index.md` and the file of each ' +
      "module, model, resource or overlay you use: a module's inputs are its `…ModuleSchema` class there. Never " +
      'guess an input. To start from nothing, read the installation page, make sure `status` finds Terraform, ' +
      'Terragrunt and AWS credentials, then call `run_octo` with `create-app` in the directory the project goes ' +
      'into. To write a module of your own, read the building-modules pages, scaffold it with `run_octo` and ' +
      'its `create-*` commands, then fill it in.',
    '4. A run is `generate`, `validate`, `lock`, `apply`, then `commit`. Run each with `run_octo`, which runs ' +
      'the installed CLI signed in. Change infrastructure only through octo.yaml and the CLI; never edit the ' +
      'state directory or the Terraform octo generates.',
    '5. Read the whole `validate` report before `apply`. Never add `--allowDestroy` on your own: show the ' +
      'user every DELETE and REPLACE the report lists, and ask. `run_octo` asks the user itself where it can.',
    '6. When a command fails, call `explain_last_run` first, then look the error up in errors.md of the ' +
      'docs and in the troubleshooting page. It shows the chunk of the Terraform log most likely to hold the ' +
      'error; ask for a neighbouring chunk only when that one does not explain the failure.',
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

  constructor(version: string, docsDirectory: string) {
    this.mcpServer = new McpServer({ name: 'octo', version }, { instructions: OctoMcpServer.INSTRUCTIONS });
    const context: OctoToolContext = { docsDirectory, server: this.mcpServer, version };

    // Register every tool.
    const tools: IOctoTool[] = [
      new StatusTool(context),
      new ReadDocsTool(context),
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
