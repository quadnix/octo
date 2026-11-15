import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { AnswerUtility } from '../../utilities/answer/answer.utility.js';
import { CredentialUtility } from '../../utilities/credential/credential.utility.js';
import { type IOctoTool, TOOL_INPUTS, type ToolInput } from '../octo-tool.interface.js';

const INPUT = { environment: TOOL_INPUTS.environment };

const OUTPUT = { environment: z.enum(['local', 'production']) };

/**
 * `sign_out`: forgets the session this machine holds for an environment.
 */
export class SignOutTool implements IOctoTool<typeof INPUT, typeof OUTPUT> {
  readonly annotations = {
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
    readOnlyHint: false,
  };

  readonly description = 'Forgets the session this machine holds for an environment. The token itself stays.';

  readonly inputSchema = INPUT;

  readonly name = 'sign_out';

  readonly outputSchema = OUTPUT;

  /**
   * {@inheritDoc IOctoTool.handle}
   */
  async handle(input: ToolInput<typeof INPUT>): Promise<CallToolResult> {
    const environment = input.environment ?? 'production';
    await CredentialUtility.remove(environment);
    return AnswerUtility.success(`Signed out of Octo (${environment}) on this machine.`, { environment });
  }
}
