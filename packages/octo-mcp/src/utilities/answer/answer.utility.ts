import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Builds what a tool answers: text the agent reads, whole: a tool says everything the agent needs in its text.
 */
export class AnswerUtility {
  /**
   * A refusal or a failure.
   */
  static failure(text: string): CallToolResult {
    return { content: [{ text, type: 'text' }], isError: true };
  }

  /**
   * An instant, in Unix milliseconds, as a person reads it.
   */
  static formatInstant(instant: number): string {
    // eslint-disable-next-line no-restricted-syntax
    return new Date(instant).toISOString();
  }

  /**
   * A tool's answer.
   */
  static success(text: string): CallToolResult {
    return { content: [{ text, type: 'text' }] };
  }
}
