import type { RuleResult } from '../services/rule/rule.service.js';
import { Event } from './event.model.js';

/**
 * This event is emitted when the app's rules have been evaluated over its graph, by `generate` before
 * it writes anything and by the rules check. It is not emitted for an app with no rules.
 *
 * @group Events/Rule
 */
export class RulesEvaluatedEvent extends Event<{ results: RuleResult[] }> {}
