import { Schema, Validate } from '@quadnix/octo';

/**
 * `SimpleAppModuleSchema` is the input schema for the `SimpleAppModule` module.
 *
 * @group Modules/App/SimpleApp
 *
 * @hideconstructor
 *
 * @see {@link SimpleAppModule} to learn more about the `SimpleAppModule` module.
 */
export class SimpleAppModuleSchema {
  /**
   * The app's name, e.g. `shop`. It names the whole graph and is part of every node's context, so renaming
   * it later renames everything under it. Name what one definition file builds: a repository holding
   * several services that share infrastructure is one app, and services built apart are an app each.
   */
  @Validate({ options: { minLength: 1 } })
  name = Schema<string>();
}
