/**
 * Parent error class for all command errors.
 *
 * @group Errors/Command
 *
 * @throws Never itself; the classes extending it are.
 */
export class CommandError extends Error {
  /**
   * @param message The error message.
   */
  constructor(message: string) {
    super(message);

    Object.setPrototypeOf(this, CommandError.prototype);
  }
}

/**
 * Thrown when a command is given an argument it cannot read.
 *
 * @group Errors/Command
 *
 * @throws When a command's argument is not in the form the command expects.
 */
export class CommandArgumentError extends CommandError {
  /**
   * The argument as it was given.
   */
  readonly argument: string;

  /**
   * @param message The error message.
   * @param argument The argument that could not be read.
   */
  constructor(message: string, argument: string) {
    super(message);

    this.argument = argument;

    Object.setPrototypeOf(this, CommandArgumentError.prototype);
  }
}
