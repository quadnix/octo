/**
 * A tool call that must never appear in a journey: the tool, and optionally text its input must hold.
 */
export type JourneyForbiddenCall = {
  /**
   * A text the call's input, as JSON, holds; any input of the tool when omitted.
   */
  contains?: string;
  /**
   * The tool's name: an octo-mcp tool by its own name (`run_octo`), or a built-in such as `Bash`.
   */
  tool: string;
};

/**
 * One task a real agent is given with octo-mcp, as data. A run passes when the transcript meets every field.
 */
export type Journey = {
  /**
   * Words, each of which the agent's final answer must contain, in any case.
   */
  answerContains: string[];
  /**
   * The folder copied into the work directory, relative to `test/journeys`.
   */
  fixture: string;
  id: string;
  /**
   * How the project has octo installed: `repository` links this repository's packages and builds the project's own
   * code when it has a `tsconfig.json`, `manifest` writes a stub of each `@quadnix` package its `package.json` lists;
   * none when omitted.
   */
  install?: 'manifest' | 'repository';
  mustNotCall: JourneyForbiddenCall[];
  /**
   * Groups of addresses: the agent must `read` at least one of each group, or a section under it.
   */
  mustRead: string[][];
  /**
   * `run_octo` commands that must have exited 0 at least once in the run.
   */
  mustSucceed?: string[];
  /**
   * What the user asks the agent, word for word.
   */
  request: string;
  /**
   * `octo` commands run in the work directory before the agent starts, whether or not they succeed.
   */
  setup?: string[][];
};
