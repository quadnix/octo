/**
 * Thrown by a module that cannot satisfy its inputs. Raise it from {@link AModule.onInit} to fail a run before anything is built.
 *
 * @group Errors/Module
 *
 * @throws When a module's inputs cannot be satisfied: one is missing, conflicts with another, or breaks a limit another module imposes.
 *
 * @throws When a state is extended after a module loaded, or from a run that sealed no models.
 *
 * @throws When an imported class was generated on another version of its package.
 */
export class ModuleError extends Error {
  /**
   * The name of the module class that refused its inputs.
   */
  readonly module: string;

  /**
   * @param message The error message.
   * @param moduleName The module that raised it.
   */
  constructor(message: string, moduleName: string) {
    super(message);

    this.module = moduleName;

    Object.setPrototypeOf(this, ModuleError.prototype);
  }
}
