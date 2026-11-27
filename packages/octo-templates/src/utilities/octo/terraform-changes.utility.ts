import type { EventPayloads } from '@quadnix/octo-event-listeners/types';

/**
 * The report `validate` journals.
 */
type ValidateReport = EventPayloads['ValidateModeCompletedEvent']['report'];

/**
 * One terraform change of a validate report.
 */
type TerraformChange = ValidateReport['intentChanges'][number]['terraformChanges'][number];

/**
 * Reads the terraform changes out of a validate report, the way a suite asserts on them.
 */
export class TerraformChangesUtility {
  /**
   * Every terraform address the plan changes for what the user changed: those under an intent change,
   * and those a change of another resource's identity carried along. Drift and uncertain addresses are
   * left out. Each change's `tfActions` is sorted, so a replacement reads `['create', 'delete']`
   * whichever order terraform planned it in.
   */
  static of(report: ValidateReport): TerraformChange[] {
    return [
      ...report.intentChanges.flatMap((intentChange) => intentChange.terraformChanges),
      ...report.attributedChanges.map(({ address, tfActions }) => ({ address, changedFields: [], tfActions })),
    ].map((change) => ({ ...change, tfActions: [...change.tfActions].sort() }));
  }
}
