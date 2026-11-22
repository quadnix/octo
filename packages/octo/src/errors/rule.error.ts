/**
 * Thrown for a rule that cannot be loaded or evaluated.
 *
 * @group Errors/Rule
 *
 * @throws When a rule is not shaped as a rule: a key is missing, unknown, or of the wrong type.
 *
 * @throws When two rules share a name.
 *
 * @throws When a rule runs at a stage octo does not run rules at.
 *
 * @throws When a rule's `select` or `assert` does not parse, names a kind, field or relationship octo
 * does not know, or returns the wrong type.
 *
 * @throws When a rule's `select`, or its `assert` on a selected thing, fails while it is evaluated.
 *
 * @throws When a rule's `assert` returns no bool on a selected thing.
 */
export class RuleError extends Error {
  /**
   * The rule's name, or its position in the rules file when it has no name.
   */
  readonly rule: string;

  /**
   * @param message The error message.
   * @param rule The rule's name.
   */
  constructor(message: string, rule: string) {
    super(message);

    this.rule = rule;

    Object.setPrototypeOf(this, RuleError.prototype);
  }
}

/**
 * Thrown by `generate` when the graph breaks a rule somewhere no exception covers.
 *
 * @group Errors/Rule
 *
 * @throws When a selected node does not satisfy a rule's `assert`, and no exception of the rule names it.
 */
export class RuleViolationError extends RuleError {
  /**
   * Each node a rule does not hold for: the rule's name and reason, the node's context or module id,
   * and the module that built it.
   */
  readonly violations: { moduleId: string; node: string; reason: string; rule: string }[];

  /**
   * @param message The error message.
   * @param violations Every uncovered violation, of every rule.
   */
  constructor(message: string, violations: RuleViolationError['violations']) {
    super(message, violations[0].rule);

    this.violations = violations;

    Object.setPrototypeOf(this, RuleViolationError.prototype);
  }
}
