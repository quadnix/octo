import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Builds what a tool answers: text the agent reads, plus the same facts as `structuredContent`.
 */
export class AnswerUtility {
  /**
   * A refusal or a failure, as text alone.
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
   * A tool's answer, matching its output schema.
   */
  static success(text: string, structuredContent: { [key: string]: unknown }): CallToolResult {
    return { content: [{ text, type: 'text' }], structuredContent };
  }
}
