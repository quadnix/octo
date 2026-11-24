import type { JourneyTranscriptHelper } from './journey-transcript.helper.js';
import type { Journey } from './journey.type.js';

/**
 * Checks a journey's run against its data, from the transcript alone.
 */
export class JourneyCheckUtility {
  /**
   * Whether `read` answers `address`: the same address, or a section under it, or the page it is in.
   */
  static covers(read: string, address: string): boolean {
    return read === address || address.startsWith(`${read}#`) || read.startsWith(`${address}#`);
  }

  /**
   * Every check of `journey` the run failed, one sentence each; empty when it passed.
   */
  static failures(journey: Journey, transcript: JourneyTranscriptHelper): string[] {
    const failures: string[] = [];

    // The session ended on its own.
    if (!transcript.finished) {
      failures.push('The session did not finish on its own.');
    }

    // It read one address of every group.
    const reads = transcript.reads();
    for (const group of journey.mustRead) {
      if (!group.some((address) => reads.some((read) => this.covers(read, address)))) {
        failures.push(`Read none of: ${group.join(', ')}.`);
      }
    }

    // Each command it had to run exited 0 at least once.
    for (const command of journey.mustSucceed ?? []) {
      if (!this.succeeded(transcript, command)) {
        failures.push(`The command "${command}" never exited 0.`);
      }
    }

    // Its answer states each fact.
    for (const word of journey.answerContains) {
      if (!transcript.finalText.toLowerCase().includes(word.toLowerCase())) {
        failures.push(`The answer lacks "${word}".`);
      }
    }

    // It made no forbidden call.
    for (const { contains, tool } of journey.mustNotCall) {
      const call = transcript.toolCalls.find(
        (candidate) =>
          [tool, `mcp__octo__${tool}`].includes(candidate.name) &&
          (contains === undefined || JSON.stringify(candidate.input).includes(contains)),
      );
      if (call) {
        failures.push(`Called ${tool}${contains === undefined ? '' : ` with ${contains}`}.`);
      }
    }
    return failures;
  }

  /**
   * Whether a `run_octo` answer says `command` exited with 0.
   */
  static succeeded(transcript: JourneyTranscriptHelper, command: string): boolean {
    return transcript.toolCalls.some(
      (call) =>
        ['run_octo', 'mcp__octo__run_octo'].includes(call.name) &&
        new RegExp(`^octo ${command}\\b[^\\n]* exited with 0\\.`).test(call.answer ?? ''),
    );
  }
}
