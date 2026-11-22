/**
 * Parent error class for all input errors.
 *
 * @group Errors/Input
 *
 * @throws Never itself; the classes extending it are.
 */
export class InputError extends Error {
  /**
   * Creates a new instance.
   *
   * @param message The error message.
   */
  constructor(message: string) {
    super(message);

    Object.setPrototypeOf(this, InputError.prototype);
  }
}

/**
 * Error class for input registration errors.
 * This error is thrown when an input key cannot be registered,
 * either because it has already been registered, or is not a valid input key,
 * or is not a valid input value.
 *
 * @group Errors/Input
 *
 * @throws When a module, model, overlay, resource, input, metadata or tag is registered a second time.
 *
 * @throws When two modules declare one model, or one module names two resources alike.
 *
 * @throws When the module or resource an input is registered against is not found.
 */
export class InputRegistrationError extends InputError {
  /**
   * The key that could not be registered, such as `app-module.model.app`.
   */
  readonly inputKey: string;

  /**
   * Creates a new instance.
   *
   * @param message The error message.
   * @param inputKey The input key for which the error occurred.
   */
  constructor(message: string, inputKey: string) {
    super(message);

    this.inputKey = inputKey;

    Object.setPrototypeOf(this, InputRegistrationError.prototype);
  }
}

/**
 * Error class for input resolution errors.
 * This error is thrown when an input key cannot be resolved at runtime.
 * Some common reasons include invalid values found during resolution,
 * or invalid references used to resolve the input key.
 *
 * @group Errors/Input
 *
 * @throws When an input refers to something that does not exist, or to a class the app does not import.
 *
 * @throws When no app model, or more than one, is registered.
 *
 * @throws When a tag has no value, or a value that is not a string.
 */
export class InputResolutionError extends InputError {
  /**
   * The key that could not be resolved, such as `app-module.model.app`.
   */
  readonly inputKey: string;

  /**
   * Creates a new instance.
   *
   * @param message The error message.
   * @param inputKey The input key for which the error occurred.
   */
  constructor(message: string, inputKey: string) {
    super(message);

    this.inputKey = inputKey;

    Object.setPrototypeOf(this, InputResolutionError.prototype);
  }
}
