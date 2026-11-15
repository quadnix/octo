import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { BackendUtility } from '../../utilities/backend/backend.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import type { IOctoTool, OctoToolContext } from '../octo-tool.interface.js';

const INPUT = {};

const OUTPUT = {
  botName: z.string(),
  environment: z.enum(['local', 'production']),
  expiresAt: z.number(),
};

/**
 * `finish_sign_in`: claims the bot session `sign_in` asked for, once the user approved it.
 */
export class FinishSignInTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly annotations = {
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
    readOnlyHint: false,
  };

  readonly description = 'Finishes signing in, once the user approved the code `sign_in` showed them.';

  readonly inputSchema = INPUT;

  readonly name = 'finish_sign_in';

  readonly outputSchema = OUTPUT;

  /**
   * @param context What every tool of the server shares.
   */
  constructor(private readonly context: OctoToolContext) {}

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle(): Promise<CallToolResult> {
    const pendingSignIn = this.context.pendingSignIn;
    if (!pendingSignIn || pendingSignIn.expiresAt <= Date.now()) {
      return AnswerUtility.failure('No sign-in is waiting to finish! Call `sign_in` first.');
    }

    // Claim the session.
    const client = BackendUtility.createAccountServiceClient(pendingSignIn.environment);
    const response = await client.claimBotSessionRequest(pendingSignIn.requestCode, {
      claimSecret: pendingSignIn.claimSecret,
    });
    if (response.status === 409) {
      return AnswerUtility.failure(
        `The code ${pendingSignIn.requestCode} is not approved yet. Ask the user to approve it, then call ` +
          '`finish_sign_in` again.',
      );
    }
    if (!BackendUtility.isSuccess(response)) {
      this.context.pendingSignIn = undefined;
      return AnswerUtility.failure(
        `Sign-in failed: ${BackendUtility.readErrorMessage(response)} Call \`sign_in\` again.`,
      );
    }

    // Keep it.
    const { botName, expiresAt, session } = response.data;
    await CredentialUtility.write(pendingSignIn.environment, { botName, expiresAt, session });
    this.context.pendingSignIn = undefined;
    return AnswerUtility.success(
      `Signed in to Octo (${pendingSignIn.environment}) as the token "${botName}", until ` +
        `${AnswerUtility.formatInstant(expiresAt)}.`,
      { botName, environment: pendingSignIn.environment, expiresAt },
    );
  }
}
