/**
 * Parent error class for all definition errors.
 *
 * @group Errors/Definition
 *
 * @throws Never itself; the classes extending it are.
 */
export class DefinitionError extends Error {
  /**
   * @param message The error message.
   */
  constructor(message: string) {
    super(message);

    Object.setPrototypeOf(this, DefinitionError.prototype);
  }
}

/**
 * Thrown when a definition file, or the rules file beside it, is missing or is not YAML.
 *
 * @group Errors/Definition
 *
 * @throws When the definition file or a required rules file does not exist.
 *
 * @throws When the definition file or the rules file cannot be parsed as YAML.
 */
export class DefinitionFileError extends DefinitionError {
  /**
   * The absolute path of the file.
   */
  readonly filePath: string;

  /**
   * @param message The error message.
   * @param filePath The file that could not be read.
   */
  constructor(message: string, filePath: string) {
    super(message);

    this.filePath = filePath;

    Object.setPrototypeOf(this, DefinitionFileError.prototype);
  }
}

/**
 * Thrown when a definition document does not have the shape its schema requires.
 *
 * @group Errors/Definition
 *
 * @throws When the definition file or the rules file fails its schema.
 *
 * @throws When the definition declares a version octo has no schema for.
 *
 * @throws When the definition holds a value that contains itself.
 */
export class DefinitionSchemaError extends DefinitionError {
  /**
   * The document that failed, such as `Definition file`.
   */
  readonly document: string;

  /**
   * Each schema failure, one line each.
   */
  readonly failures: string[];

  /**
   * @param message The error message.
   * @param document The document that failed.
   * @param failures Each failure found in it.
   */
  constructor(message: string, document: string, failures: string[] = []) {
    super(message);

    this.document = document;
    this.failures = failures;

    Object.setPrototypeOf(this, DefinitionSchemaError.prototype);
  }
}

/**
 * Thrown when a value in the definition cannot be turned into what it names.
 *
 * @group Errors/Definition
 *
 * @throws When a `${env.KEY}` reference names a key `env` does not declare, or a boolean key holds a non-boolean.
 *
 * @throws When a `${import ...}` reference is malformed, or names a path or an export that cannot be imported.
 *
 * @throws When a module names a class the definition does not import.
 *
 * @throws When the state provider is none octo knows.
 */
export class DefinitionValueError extends DefinitionError {
  /**
   * The key, reference or name the value was found under.
   */
  readonly key: string;

  /**
   * @param message The error message.
   * @param key The key, reference or name that holds the value.
   */
  constructor(message: string, key: string) {
    super(message);

    this.key = key;

    Object.setPrototypeOf(this, DefinitionValueError.prototype);
  }
}
