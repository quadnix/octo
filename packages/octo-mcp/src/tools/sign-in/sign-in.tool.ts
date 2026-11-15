import { randomUUID } from 'node:crypto';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { BrowserUtility } from '../../utilities/browser/browser.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { type IOctoTool, type OctoToolContext, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

const INPUT = { environment: TOOL_INPUTS.environment };

const OUTPUT = {
  botName: z.string().optional().describe('The token already signed in, when there is one.'),
  code: z.string().optional().describe('The code the user approves.'),
  expiresAt: z.number().describe('When the session or the code expires.'),
  url: z.string().optional().describe('The page where the user approves the code.'),
};

/**
 * `sign_in`: asks Octo for a bot session the user approves in the web app; `finish_sign_in` claims it.
 */
export class SignInTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly description =
    'Starts signing the agent in to Octo: answers with a link and a code the user approves in the web app ' +
    'with one of their Personal Access Tokens. Call `finish_sign_in` once they did.';

  readonly inputSchema = INPUT;

  readonly name = 'sign_in';

  readonly outputSchema = OUTPUT;

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle(input: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const environment = input.environment ?? 'production';
    const credential = await CredentialUtility.read(environment);
    if (credential) {
      return AnswerUtility.success(
        `Already signed in to Octo (${environment}) as the token "${credential.botName}", until ` +
          `${AnswerUtility.formatInstant(credential.expiresAt)}. Call \`sign_out\` first to sign in as another.`,
        { botName: credential.botName, expiresAt: credential.expiresAt },
      );
    }

    // Ask for a bot session.
    const client = BackendUtility.createAccountServiceClient(environment);
    const response = await client.createBotSessionRequest();
    if (!BackendUtility.isSuccess(response)) {
      return AnswerUtility.failure(`Cannot start signing in: ${BackendUtility.readErrorMessage(response)}`);
    }
    const { claimSecret, expiresAt, requestCode } = response.data;
    this.context.pendingSignIn = { claimSecret, environment, expiresAt, requestCode };

    // Send the user to the page that approves it.
    const url = `${BackendUtility.WEB_APP_URLS[environment]}agent?code=${requestCode}`;
    const message = `Approve the code ${requestCode} in Octo, with one of your Personal Access Tokens.`;
    const server = this.context.server.server;
    if (server.getClientCapabilities()?.elicitation?.url) {
      await server.elicitInput({ elicitationId: randomUUID(), message, mode: 'url', url });
    } else {
      BrowserUtility.open(url);
    }
    return AnswerUtility.success(
      `Tell the user: open ${url}, sign in, choose a token, and approve the code ${requestCode}. The code ` +
        `expires at ${AnswerUtility.formatInstant(expiresAt)}. Call \`finish_sign_in\` once they say they approved it.`,
      { code: requestCode, expiresAt, url },
    );
  }
}
