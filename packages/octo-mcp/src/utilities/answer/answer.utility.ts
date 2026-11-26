import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Builds what a tool answers: text the agent reads, whole: a tool says everything the agent needs in its text.
 */
export class AnswerUtility {
  /**
   * A count with its noun, such as `1 entry` or `2 entries`.
   */
  static count(count: number, singular: string, plural: string): string {
    return `${count} ${count === 1 ? singular : plural}`;
  }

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
   * A tool's answer. `meta` rides in the result's `_meta` for the client; the text the agent reads is unchanged.
   */
  static success(text: string, meta?: Record<string, unknown>): CallToolResult {
    return { content: [{ text, type: 'text' }], ...(meta ? { _meta: meta } : {}) };
  }
}
