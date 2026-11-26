import type { ParseResult } from '@marcbachmann/cel-js';
import { Factory } from '../../decorators/factory.decorator.js';
import { RuleError, RuleViolationError } from '../../errors/index.js';
import { RulesEvaluatedEvent } from '../../events/index.js';
import { Container } from '../../functions/container/container.js';
import { EventService } from '../event/event.service.js';
import { ModelSerializationService } from '../serialization/model/model-serialization.service.js';
import { ResourceSerializationService } from '../serialization/resource/resource-serialization.service.js';
import { RuleGraphHelper } from './rule-graph.helper.js';
import { ANY_TYPE, RuleVocabularyHelper } from './rule-vocabulary.helper.js';

/**
 * The stages octo checks rules at.
 */
const RULE_STAGES = ['generate'] as const;

/**
 * When in the lifecycle a rule is checked. `generate` checks the graph before it writes anything.
 *
 * @internal
 */
export type RuleStage = (typeof RULE_STAGES)[number];

/**
 * One rule: an assertion about the infrastructure, with its reason. Each thing the CEL expression
 * `select` returns must satisfy the CEL expression `assert`, unless an exception names it among them.
 *
 * @internal
 */
export type RuleDefinition = {
  /**
   * A CEL expression over `self`, one thing `select` chose, returning whether the rule holds for it.
   */
  assert: string;

  /**
   * The things `select` returned that the rule does not hold for yet, each with its reason: a module by
   * its id, a node by its context.
   */
  exceptions?: { node: string; reason: string }[];

  /**
   * How results name the rule, unique among the rules.
   */
  name: string;

  /**
   * Why the rule exists, which every result and refusal repeats.
   */
  reason: string;

  /**
   * A CEL expression returning the list of modules or nodes the rule is about.
   */
  select: string;

  /**
   * When the rule is checked. Defaults to `generate`, the only stage so far.
   */
  stage?: RuleStage;
};

/**
 * What one rule found over the graph.
 *
 * @group Rules
 */
export type RuleResult = {
  /**
   * The rule's name.
   */
  name: string;

  /**
   * Why the rule exists.
   */
  reason: string;

  /**
   * How many things `select` chose. A rule choosing nothing holds trivially, and is reported.
   */
  selected: number;

  /**
   * Each exception on a selected thing the rule now holds for, which the rule's author can remove.
   */
  staleExceptions: { node: string; reason: string }[];

  /**
   * What `select` returns: `module` for a list of modules, `node` for a list of models, overlays or resources.
   */
  subject: 'module' | 'node';

  /**
   * Each exception naming nothing `select` returned, such as a misspelled context or a module id where
   * `select` returns nodes, which the rule's author must correct or remove.
   */
  unmatchedExceptions: { node: string; reason: string }[];

  /**
   * Each selected thing the rule does not hold for: by its module id or node context, the module that
   * built it, and the exception letting it through if one does.
   */
  violations: { exception?: string; moduleId: string; node: string }[];
};

/**
 * A rule whose expressions parsed and type checked.
 */
type LoadedRule = {
  assert: ParseResult;
  definition: RuleDefinition;
  select: ParseResult;
  subject: RuleResult['subject'];
};

/**
 * Holds the app's rules, and evaluates them over the graph.
 *
 * @internal
 */
export class RuleService {
  private static readonly KEYS = Object.keys({
    assert: true,
    exceptions: true,
    name: true,
    reason: true,
    select: true,
    stage: true,
  } satisfies { [K in keyof RuleDefinition]-?: true });

  private rules: LoadedRule[] = [];

  private vocabulary: RuleVocabularyHelper | undefined;

  /**
   * @internal
   */
  constructor(
    private readonly eventService: EventService,
    private readonly modelSerializationService: ModelSerializationService,
    private readonly resourceSerializationService: ResourceSerializationService,
  ) {}

  /**
   * Parses and type checks one expression of a rule, returning its type.
   */
  private static check(
    environment: RuleVocabularyHelper['environment'],
    rule: RuleDefinition,
    part: 'assert' | 'select',
  ): string {
    let result: ReturnType<RuleVocabularyHelper['environment']['check']>;
    try {
      result = environment.check(rule[part]);
    } catch (error) {
      result = { error: error as NonNullable<typeof result.error>, valid: false };
    }
    if (!result.valid) {
      throw new RuleError(`Rule "${rule.name}" ${part} is invalid! ${RuleService.summarize(result.error)}`, rule.name);
    }
    return result.type!;
  }

  /**
   * Refuses a rule not shaped as one, before its expressions are read.
   */
  private static checkShape(definition: unknown, position: string): RuleDefinition {
    const isText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

    // Refuse a rule that is not a mapping.
    if (typeof definition !== 'object' || definition === null || Array.isArray(definition)) {
      throw new RuleError(`Rule ${position} must be a mapping!`, position);
    }

    // Refuse an unknown key, a missing one, or a stage octo does not check rules at.
    const rule = definition as { [key: string]: unknown };
    const name = isText(rule.name) ? rule.name : position;
    const unknownKey = Object.keys(rule).find((key) => !RuleService.KEYS.includes(key));
    if (unknownKey !== undefined) {
      throw new RuleError(`Rule "${name}" has an unknown key "${unknownKey}"!`, name);
    }
    for (const key of ['name', 'reason', 'select', 'assert']) {
      if (!isText(rule[key])) {
        throw new RuleError(`Rule "${name}" must have a "${key}"!`, name);
      }
    }
    if (rule.stage !== undefined && !(RULE_STAGES as readonly unknown[]).includes(rule.stage)) {
      throw new RuleError(`Rule "${name}" stage "${String(rule.stage)}" is not supported!`, name);
    }

    // Refuse an exception that is not a node and its reason.
    const exceptions = rule.exceptions ?? [];
    const isException = (e: unknown): boolean =>
      typeof e === 'object' &&
      e !== null &&
      Object.keys(e).every((key) => key === 'node' || key === 'reason') &&
      isText((e as { node?: unknown }).node) &&
      isText((e as { reason?: unknown }).reason);
    if (!Array.isArray(exceptions) || !exceptions.every(isException)) {
      throw new RuleError(`Rule "${name}" exceptions must each be a "node" and its "reason"!`, name);
    }

    return rule as RuleDefinition;
  }

  /**
   * An error's one-line summary, without CEL's source excerpt.
   */
  private static summarize(error: unknown): string {
    const { message, summary } = error as { message?: string; summary?: string };
    return summary ?? message?.split('\n')[0] ?? String(error);
  }

  /**
   * Refuses results holding a violation no exception lets through.
   *
   * @throws {@link RuleViolationError} Naming every uncovered violation, of every rule.
   */
  assertResults(results: RuleResult[]): void {
    const violations = results.flatMap((result) =>
      result.violations
        .filter((v) => v.exception === undefined)
        .map((v) => ({
          moduleId: v.moduleId,
          node: v.node,
          reason: result.reason,
          rule: result.name,
        })),
    );
    if (violations.length > 0) {
      const rules = new Set(violations.map((v) => v.rule)).size;
      throw new RuleViolationError(`${rules} rule(s) do not hold!`, violations);
    }
  }

  /**
   * Evaluates each rule over the graph, in order, and announces the results when the app has rules.
   *
   * @throws {@link RuleError} When a rule's `select`, or its `assert` on a selected thing, fails, or
   * its `assert` returns no bool.
   */
  async evaluate(): Promise<RuleResult[]> {
    if (this.rules.length === 0) {
      return [];
    }

    // Read the graph as it is now.
    const graph = await RuleGraphHelper.create(this.vocabulary!);
    const variables = graph.getVariables();
    const results: RuleResult[] = [];

    for (const { assert, definition, select, subject: ruleSubject } of this.rules) {
      const exceptions = definition.exceptions ?? [];

      // Select what the rule is about.
      let selected: unknown[];
      try {
        selected = select(variables) as unknown[];
      } catch (error) {
        throw new RuleError(
          `Rule "${definition.name}" select cannot be evaluated! ${RuleService.summarize(error)}`,
          definition.name,
        );
      }

      // Judge each selected thing, letting through the ones an exception names as select returned them.
      const selectedNodes = new Set<string>();
      const violations: RuleResult['violations'] = [];
      for (const value of selected) {
        const subject = graph.getSubject(value)!;
        selectedNodes.add(subject.node);

        let holds: unknown;
        try {
          holds = assert({ ...variables, self: value });
        } catch (error) {
          throw new RuleError(
            `Rule "${definition.name}" assert cannot be evaluated on "${subject.node}"! ${RuleService.summarize(error)}`,
            definition.name,
          );
        }
        if (typeof holds !== 'boolean') {
          throw new RuleError(
            `Rule "${definition.name}" assert must return a bool on "${subject.node}", not "${typeof holds}"!`,
            definition.name,
          );
        }
        if (holds) {
          continue;
        }

        const exception = exceptions.find((e) => e.node === subject.node);
        violations.push({
          ...(exception === undefined ? {} : { exception: exception.node }),
          ...subject,
        });
      }

      results.push({
        name: definition.name,
        reason: definition.reason,
        selected: selected.length,
        staleExceptions: exceptions.filter(
          (e) => selectedNodes.has(e.node) && !violations.some((v) => v.exception === e.node),
        ),
        subject: ruleSubject,
        unmatchedExceptions: exceptions.filter((e) => !selectedNodes.has(e.node)),
        violations,
      });
    }

    this.eventService.emit(new RulesEvaluatedEvent(undefined, { results }));
    return results;
  }

  /**
   * Checks each rule's shape and type checks its expressions against the vocabulary: a kind, field or
   * relationship the vocabulary does not hold is refused here, never at evaluation.
   *
   * Each rule is type checked against every node class registered when the first rules are.
   *
   * @param definitions The rules, as a rules file holds them.
   * @throws {@link RuleError} Naming the first rule that cannot be registered.
   */
  register(definitions: RuleDefinition[]): void {
    // Build the vocabulary once, from every node class registered by now.
    const vocabulary = (this.vocabulary ??= new RuleVocabularyHelper([
      ...Object.values(this.modelSerializationService.getClasses()),
      ...Object.values(this.resourceSerializationService.getClasses()),
    ]));

    // Check each rule, and keep the ones that load.
    const names = this.rules.map((r) => r.definition.name);
    const rules: LoadedRule[] = [];
    for (const [index, definition] of definitions.entries()) {
      const rule = RuleService.checkShape(definition, `#${index + 1}`);
      if (names.includes(rule.name)) {
        throw new RuleError(`Rule "${rule.name}" is defined twice!`, rule.name);
      }
      names.push(rule.name);

      // Type check the select, which must return a list of what the vocabulary names.
      const selectType = RuleService.check(vocabulary.environment, rule, 'select');
      const elementType = /^list<(.+)>$/.exec(selectType)?.[1];
      if (elementType === undefined || !vocabulary.isSubjectType(elementType)) {
        throw new RuleError(
          `Rule "${rule.name}" select must return a list of modules or nodes, not "${selectType}"!`,
          rule.name,
        );
      }

      // Type check the assert over one selected thing.
      const assertEnvironment = vocabulary.environment.clone().registerVariable('self', elementType);
      const assertType = RuleService.check(assertEnvironment, rule, 'assert');
      if (assertType !== 'bool' && assertType !== ANY_TYPE) {
        throw new RuleError(`Rule "${rule.name}" assert must return a bool, not "${assertType}"!`, rule.name);
      }

      rules.push({
        assert: assertEnvironment.parse(rule.assert),
        definition: rule,
        select: vocabulary.environment.parse(rule.select),
        subject: vocabulary.isModuleType(elementType) ? 'module' : 'node',
      });
    }

    this.rules.push(...rules);
  }
}

/**
 * @internal
 */
@Factory<RuleService>(RuleService)
export class RuleServiceFactory {
  private static instance: RuleService;

  /**
   * @internal
   */
  static async create(forceNew: boolean = false): Promise<RuleService> {
    const [eventService, modelSerializationService, resourceSerializationService] = await Promise.all([
      Container.getInstance().get(EventService),
      Container.getInstance().get(ModelSerializationService),
      Container.getInstance().get(ResourceSerializationService),
    ]);

    if (!this.instance) {
      this.instance = new RuleService(eventService, modelSerializationService, resourceSerializationService);
    }

    if (forceNew) {
      this.instance['rules'] = [];
      this.instance['vocabulary'] = undefined;
    }

    return this.instance;
  }
}
