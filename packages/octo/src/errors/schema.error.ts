/**
 * Thrown when a value cannot be read as a schema - its schema cannot be determined, or a property is missing.
 *
 * @group Errors/Schema
 *
 * @throws When a value's schema cannot be determined.
 *
 * @throws When a property of a schema cannot be resolved.
 */
export class SchemaError extends Error {
  /**
   * The name of the schema class, or of the class whose schema was looked for.
   */
  readonly schemaClassName: string;

  /**
   * @param message The error message.
   * @param schemaClassName The schema the value was being read as.
   */
  constructor(message: string, schemaClassName: string) {
    super(message);

    this.schemaClassName = schemaClassName;

    Object.setPrototypeOf(this, SchemaError.prototype);
  }
}

/**
 * Thrown when a property of a schema fails its validation. Carries what the validator threw.
 *
 * @group Errors/Schema
 *
 * @throws When a property of a schema fails its validation.
 */
export class SchemaValidationError extends SchemaError {
  /**
   * What the validator threw. Carried as a property of its own rather than as the `Error` cause:
   * without it a nested property's failure reads only as the name of the top-level input it arrived
   * under, and which value failed is the whole question.
   */
  readonly validationError: unknown;

  /**
   * @param message The error message.
   * @param schemaClassName The schema the value was being read as.
   * @param validationError What the validator threw.
   */
  constructor(message: string, schemaClassName: string, validationError: unknown) {
    super(message, schemaClassName);

    this.validationError = validationError;

    Object.setPrototypeOf(this, SchemaValidationError.prototype);
  }
}
