import type { JourneyTranscript } from './journey-transcript.js';

/**
 * What a journey's setup and check are handed: the folder the agent works in.
 */
export type JourneyContext = {
  workDirectory: string;
};

/**
 * One task a real agent is given with octo-mcp, and how its result is judged.
 */
export interface IJourney {
  /**
   * Every expectation the result failed, each in a sentence; empty when the result is correct.
   */
  check(context: JourneyContext, transcript: JourneyTranscript): Promise<string[]>;

  /**
   * The folder copied into the work directory before setup, or `undefined` to start empty.
   */
  readonly fixtureDirectory?: string;

  readonly name: string;

  /**
   * Whether setup applies infrastructure to the journeys' own LocalStack.
   */
  readonly needsLocalstack: boolean;

  /**
   * Whether the user has installed octo in the project, so the work directory links the repository's packages.
   */
  readonly octoInstalled: boolean;

  /**
   * What the user asks the agent, word for word.
   */
  readonly prompt: string;

  /**
   * Brings the work directory to where the user stands when they ask.
   */
  setup(context: JourneyContext): Promise<void>;
}
