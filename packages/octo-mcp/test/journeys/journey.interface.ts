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
   * What answers the task, as groups of addresses an agent can `read`: each group is met by reading one of its
   * addresses, or a section under one. A read answering no group counts as extra.
   */
  readonly answers: string[][];

  /**
   * Every expectation the result failed that code can check, such as a file written or a tool called, each in a
   * sentence; empty when it meets them all.
   */
  check(context: JourneyContext, transcript: JourneyTranscript): Promise<string[]>;

  /**
   * The folder copied into the work directory before setup, or `undefined` to start empty.
   */
  readonly fixtureDirectory?: string;

  /**
   * The most one run may spend, when it is not the runner's.
   */
  readonly maxBudgetDollars?: number;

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
   * What the agent's final answer must say, a statement each, graded by a model.
   */
  readonly rubric: string[];

  /**
   * Brings the work directory to where the user stands when they ask.
   */
  setup(context: JourneyContext): Promise<void>;
}
