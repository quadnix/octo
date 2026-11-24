/**
 * One tool the agent called, with what it passed and what it answered, when the stream holds the answer.
 */
export type JourneyToolCall = { answer?: string; id?: string; input: { [key: string]: unknown }; name: string };

/**
 * What a journey spent, summed over every model the session used.
 */
export type JourneyUsage = {
  costDollars: number;
};

type StreamLine =
  | {
      message: {
        content: {
          content?: string | { text?: string }[];
          id?: string;
          input?: { [key: string]: unknown };
          name?: string;
          tool_use_id?: string;
          type: string;
        }[];
      };
      type: 'assistant' | 'user';
    }
  | {
      api_error_status?: number;
      duration_ms: number;
      is_error: boolean;
      modelUsage?: { [model: string]: { costUSD: number } };
      num_turns: number;
      result?: string;
      subtype: string;
      type: 'result';
    }
  | { type: string };

/**
 * A headless agent session, read from the `stream-json` lines `claude -p` prints.
 */
export class JourneyTranscriptHelper {
  /**
   * What the API answered when it refused the session, such as a usage limit reached, or `undefined` when it did not.
   */
  readonly apiError?: string;

  readonly durationMs: number;

  readonly finalText: string;

  readonly finished: boolean;

  readonly toolCalls: JourneyToolCall[] = [];

  readonly usage: JourneyUsage = { costDollars: 0 };

  /**
   * @param streamJson What `claude -p --output-format stream-json` printed.
   */
  constructor(streamJson: string) {
    let result: Extract<StreamLine, { type: 'result' }> | undefined;
    for (const line of streamJson.split('\n').filter((text) => text.trim().startsWith('{'))) {
      const parsed = JSON.parse(line) as StreamLine;
      if (parsed.type === 'assistant' && 'message' in parsed) {
        for (const block of parsed.message.content.filter((content) => content.type === 'tool_use')) {
          this.toolCalls.push({ id: block.id, input: block.input ?? {}, name: block.name! });
        }
      } else if (parsed.type === 'user' && 'message' in parsed && Array.isArray(parsed.message.content)) {
        for (const block of parsed.message.content.filter((content) => content.type === 'tool_result')) {
          const call = this.toolCalls.find((candidate) => candidate.id === block.tool_use_id);
          if (call) {
            call.answer = Array.isArray(block.content)
              ? block.content.map((part) => part.text ?? '').join('\n')
              : (block.content ?? '');
          }
        }
      } else if (parsed.type === 'result') {
        result = parsed as Extract<StreamLine, { type: 'result' }>;
      }
    }

    this.apiError = result?.api_error_status ? (result.result ?? String(result.api_error_status)) : undefined;
    this.durationMs = result?.duration_ms ?? 0;
    this.finalText = result?.result ?? '';
    this.finished = result?.subtype === 'success' && !result.is_error;
    for (const model of Object.values(result?.modelUsage ?? {})) {
      this.usage.costDollars += model.costUSD;
    }
  }

  /**
   * Every address the agent read with octo-mcp's `read`, in order.
   */
  reads(): string[] {
    return this.toolCalls
      .filter((call) => call.name === 'mcp__octo__read' && typeof call.input.address === 'string')
      .map((call) => call.input.address as string);
  }

  /**
   * Every search and read of octo-mcp, in order, one short line each.
   */
  steps(): string[] {
    return this.toolCalls
      .filter((call) => call.name === 'mcp__octo__search' || call.name === 'mcp__octo__read')
      .map((call) =>
        call.name === 'mcp__octo__read'
          ? `read ${String(call.input.address)}`
          : `search ${String(call.input.collection)}: ${String(call.input.words)}`,
      );
  }
}
