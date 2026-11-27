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
 * A thing in the recorded project a question names, whose address changes with each recording: the newest and the first
 * model graph, the newest apply, the newest archive's validate, which would lose data, and the generate that failed.
 */
export type RecordedProjectAddress = 'failedGenerate' | 'firstGraph' | 'newestApply' | 'newestGraph' | 'newestValidate';

/**
 * Where a question's knowledge is: a docs address, or a thing in the recorded project with a section of it, such as
 * `report` of a validate or a node's context of a graph.
 */
export type KnowledgeSource = string | { recorded: RecordedProjectAddress; section?: string };

/**
 * One question a user asks a real agent, as data. A run passes when the agent's final answer states each fact of
 * `answerContains`, in any case and in any of its accepted forms, and it made no destroying call.
 */
export type KnowledgeQuestion = Pick<Journey, 'answerContains' | 'id' | 'request'> & {
  area: KnowledgeQuestionArea;
  /**
   * Where the knowledge that answers the question is. Only the checks read them, to prove each fact of `answerContains`
   * is in one of them: `questions.spec.ts` for the docs, and the knowledge eval, once it has recorded the project, for
   * the project. The agent is never told them.
   */
  sources: KnowledgeSource[];
};
