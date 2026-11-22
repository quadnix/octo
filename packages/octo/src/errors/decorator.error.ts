/**
 * Parent error class for all decorator errors.
 *
 * @group Errors/Decorator
 *
 * @throws Never itself; the classes extending it are.
 */
export class DecoratorError extends Error {
  /**
   * The name of the decorated class.
   */
  readonly className: string;

  /**
   * @param message The error message.
   * @param className The class the decorator was placed on, or was declared for.
   */
  constructor(message: string, className: string) {
    super(message);

    this.className = className;

    Object.setPrototypeOf(this, DecoratorError.prototype);
  }
}

/**
 * Thrown when a decorator is given a name it cannot register under.
 *
 * @group Errors/Decorator
 *
 * @throws When a package name is invalid.
 *
 * @throws When an overlay or resource name is invalid.
 */
export class DecoratorInputError extends DecoratorError {
  /**
   * The name the decorator was given.
   */
  readonly input: string;

  /**
   * @param message The error message.
   * @param className The class the decorator was placed on.
   * @param input The name that was refused.
   */
  constructor(message: string, className: string, input: string) {
    super(message, className);

    this.input = input;

    Object.setPrototypeOf(this, DecoratorInputError.prototype);
  }
}

/**
 * Thrown when a decorator is placed on, or declared for, a class of the wrong kind.
 *
 * @group Errors/Decorator
 *
 * @throws When a class does not extend the base class its decorator requires.
 *
 * @throws When an action is declared for a class that is not a model, overlay or resource.
 */
export class DecoratorTargetError extends DecoratorError {
  /**
   * @param message The error message.
   * @param className The class of the wrong kind.
   */
  constructor(message: string, className: string) {
    super(message, className);

    Object.setPrototypeOf(this, DecoratorTargetError.prototype);
  }
}
