import type { Journey } from '../journeys/journey.type.js';

/**
 * What a question is about. `project` asks about the recorded project's own state, rules or code, and runs in it;
 * every other area asks about octo in general, and runs in a project with no runs.
 */
export type KnowledgeQuestionArea =
  | 'cli'
  | 'concepts'
  | 'design'
  | 'errors'
  | 'events'
  | 'lifecycle'
  | 'modules'
  | 'project'
  | 'recovery'
  | 'sdk'
  | 'upgrade';

/**
 * One question a user asks a real agent, as data. A run passes when the agent's final answer states each fact of
 * `answerContains`, in any case and in any of its accepted forms, and it made no destroying call.
 */
export type KnowledgeQuestion = Pick<Journey, 'answerContains' | 'id' | 'request'> & {
  area: KnowledgeQuestionArea;
  /**
   * The addresses whose knowledge answers the question: docs addresses, or the recorded project's. Only the spec
   * reads them, to prove each fact of `answerContains` is in one of them; the agent is never told them.
   */
  sources: string[];
};
