/**
 * The name of each `octo` command, as typed after `octo`, by the name `@quadnix/octo-build/commands` exports the
 * command under. It imports no command, so a program that only names commands loads none of their code.
 *
 * @internal
 */
export class CommandNameUtility {
  /**
   * Each command's name, by its export.
   */
  static readonly NAMES = {
    applyCommand: 'apply',
    buildCommand: 'build',
    checkRulesCommand: 'check-rules',
    commitCommand: 'commit',
    createAnchorCommand: 'create-anchor',
    createAppCommand: 'create-app',
    createExternalResourceCommand: 'create-external-resource',
    createModelCommand: 'create-model',
    createModuleCommand: 'create-module',
    createOverlayCommand: 'create-overlay',
    createTerraformResourceCommand: 'create-terraform-resource',
    generateCommand: 'generate',
    getResponseCommand: 'get-response',
    lockCommand: 'lock',
    runActionCommand: 'run-action',
    unlockCommand: 'unlock',
    validateCommand: 'validate',
  } as const;
}
