/**
 * Parent error class for all terraform errors, and the one thrown when terraform cannot plan.
 *
 * @group Errors/Terraform
 *
 * @throws When terraform cannot plan a folder a test generated.
 */
export class TerraformError extends Error {
  /**
   * @param message The error message.
   */
  constructor(message: string) {
    super(message);

    Object.setPrototypeOf(this, TerraformError.prototype);
  }
}

/**
 * Thrown when a terraform or terragrunt command exits non-zero. Carries the command's arguments, exit code,
 * the stdout of a command asked for JSON, and the end of its stderr.
 *
 * @group Errors/Terraform
 *
 * @throws When a terraform or terragrunt command exits non-zero.
 */
export class TerraformCommandError extends TerraformError {
  /**
   * The arguments the command ran with.
   */
  readonly args: string[];

  /**
   * The command's exit code.
   */
  readonly exitCode: number;

  /**
   * What the command wrote to stderr.
   */
  readonly stderr: string;

  /**
   * What the command wrote to stdout.
   */
  readonly stdout: string;

  /**
   * @param message The error message.
   * @param args The arguments the command was invoked with.
   * @param exitCode The command's exit code.
   * @param stdout The command's standard output, kept only for a command asked for JSON.
   * @param stderr The last 64 KB the command wrote to standard error.
   */
  constructor(message: string, args: string[], exitCode: number, stdout: string, stderr: string) {
    super(message);

    this.args = args;
    this.exitCode = exitCode;
    this.stdout = stdout;
    this.stderr = stderr;

    Object.setPrototypeOf(this, TerraformCommandError.prototype);
  }
}

/**
 * Thrown when terraform returns JSON in a shape octo does not read, naming the module folder it came
 * from.
 *
 * @group Errors/Terraform
 *
 * @throws When terraform's state or outputs are JSON in a shape octo does not read.
 */
export class TerraformFormatError extends TerraformError {
  /**
   * The module folder whose terraform output could not be read.
   */
  readonly moduleDir: string;

  /**
   * @param message The error message.
   * @param moduleDir The module folder whose command returned the JSON.
   */
  constructor(message: string, moduleDir: string) {
    super(message);

    this.moduleDir = moduleDir;

    Object.setPrototypeOf(this, TerraformFormatError.prototype);
  }
}
