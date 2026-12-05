import type { IUnknownModelAction, ResourceSerializedSchema, UnknownResource } from '../app.type.js';
import type { Diff } from '../functions/diff/diff.js';
import type { ValidationUtility } from '../utilities/validation/validation.utility.js';

/**
 * Parent error class for all transaction errors.
 *
 * @group Errors/Transaction
 *
 * @throws When a run needs the app locked and it is not, or state is a version this octo does not read.
 *
 * @throws When two resources use a name the provider keeps unique.
 *
 * @throws When a commit finds terraform outputs missing or null after an apply.
 *
 * @throws When the state management service cannot be reached.
 *
 * @throws When a test boots with a state provider that may write to shared state.
 */
export class TransactionError extends Error {
  /**
   * @param message The error message.
   */
  constructor(message: string) {
    super(message);

    Object.setPrototypeOf(this, TransactionError.prototype);
  }
}

/**
 * Thrown when the app lock is refused: another run holds it (`held`), the lock to resume is not the
 * one held (`not-held`), the state moved since it was last refreshed (`state-moved`), or the state
 * holds journal files of a run that was never archived (`unfinished`), named in `stateFileNames`.
 *
 * @group Errors/Transaction
 *
 * @throws When another run holds the lock, or the lock given is not the one held.
 *
 * @throws When a command that needs the app locked runs while the app is not locked.
 *
 * @throws When state moved since it was last read, or holds a run that was never archived.
 */
export class AppLockError extends TransactionError {
  /**
   * The lock held now, when one is: its id, the commit it was taken on, who took it and when (epoch
   * milliseconds).
   */
  readonly holder?: { commitId?: string; context?: string; lockId: string; takenAt?: number };

  /**
   * For `state-moved`, the newest commit in state, which the run never read.
   */
  readonly newestCommitId?: string;

  /**
   * Why the lock was refused.
   */
  readonly reason: 'held' | 'not-held' | 'state-moved' | 'unfinished';

  /**
   * For `state-moved`, the commit the run last read.
   */
  readonly refreshedCommitId?: string;

  /**
   * For `unfinished`, the journal files of the run that was never archived.
   */
  readonly stateFileNames?: string[];

  /**
   * @param message The error message.
   * @param details Why the lock was refused, and what the state provider knows about it.
   */
  constructor(
    message: string,
    details: {
      holder?: AppLockError['holder'];
      newestCommitId?: string;
      reason: AppLockError['reason'];
      refreshedCommitId?: string;
      stateFileNames?: string[];
    },
  ) {
    super(message);

    this.holder = details.holder;
    this.newestCommitId = details.newestCommitId;
    this.reason = details.reason;
    this.refreshedCommitId = details.refreshedCommitId;
    this.stateFileNames = details.stateFileNames;

    Object.setPrototypeOf(this, AppLockError.prototype);
  }
}

/**
 * Thrown when a run tries to change resources that a previous run left in an unsettled state. Commit or resolve those first.
 *
 * @group Errors/Transaction
 *
 * @throws When a run changes resources a previous run left unsettled.
 */
export class DiffsOnDirtyResourcesTransactionError extends TransactionError {
  /**
   * The diffs the run wanted to apply.
   */
  readonly diffs: ReturnType<Diff['toJSON']>[];

  /**
   * The resources a previous run left unsettled.
   */
  readonly dirtyResources: ResourceSerializedSchema[];

  /**
   * @param message The error message.
   * @param diffs The diffs the run was trying to apply.
   * @param dirtyResources The resources left unsettled by an earlier run.
   */
  constructor(message: string, diffs: Diff[], dirtyResources: UnknownResource[]) {
    super(message);

    this.diffs = diffs.map((d) => d.toJSON());
    this.dirtyResources = dirtyResources.map((r) => r.synth());

    Object.setPrototypeOf(this, DiffsOnDirtyResourcesTransactionError.prototype);
  }
}

/**
 * Thrown when an action asks for an input its module never received.
 *
 * @group Errors/Transaction
 *
 * @throws When an action asks for an input its module never received.
 */
export class InputNotFoundTransactionError extends TransactionError {
  /**
   * The name of the action that asked for the input.
   */
  readonly action: string;

  /**
   * The diff being handled.
   */
  readonly diff: ReturnType<Diff['toJSON']>;

  /**
   * The key of the missing input.
   */
  readonly key: string;

  /**
   * @param message The error message.
   * @param action The action asking for the input.
   * @param diff The diff it was handling.
   * @param key The input key that was not found.
   */
  constructor(message: string, action: IUnknownModelAction, diff: Diff, key: string) {
    super(message);

    this.action = action.constructor.name;
    this.diff = diff.toJSON();
    this.key = key;

    Object.setPrototypeOf(this, InputNotFoundTransactionError.prototype);
  }
}

/**
 * Thrown when a state file is read and does not exist. Octo treats it as a first run, not a failure.
 *
 * @group Errors/Transaction
 *
 * @throws When a state provider is asked for a state file it does not hold.
 */
export class StateNotFoundTransactionError extends TransactionError {
  /**
   * The name of the state file that was not found.
   */
  readonly stateFileName: string;

  /**
   * @param message The error message.
   * @param stateFileName The name of the state file that was not found.
   */
  constructor(message: string, stateFileName: string) {
    super(message);

    this.stateFileName = stateFileName;

    Object.setPrototypeOf(this, StateNotFoundTransactionError.prototype);
  }
}

/**
 * Thrown when a model action itself throws. Carries the action and the diff it was handling.
 *
 * @group Errors/Transaction
 *
 * @throws When a model action fails, such as when a resource it reads is not found.
 */
export class ModelActionExceptionTransactionError extends TransactionError {
  /**
   * The name of the action class.
   */
  readonly actionClassName: string;

  /**
   * The diff being handled.
   */
  readonly diff: ReturnType<Diff['toJSON']>;

  /**
   * @param message The error message.
   * @param diff The diff the action was handling.
   * @param actionClassName The action that failed.
   */
  constructor(message: string, diff: Diff, actionClassName: string) {
    super(message);

    this.actionClassName = actionClassName;
    this.diff = diff.toJSON();

    Object.setPrototypeOf(this, ModelActionExceptionTransactionError.prototype);
  }
}

/**
 * Thrown when a diff is produced that no registered action accepts - usually a missing `@Action`, or a `filter()` that is too narrow.
 *
 * @group Errors/Transaction
 *
 * @throws When no registered action accepts a diff.
 */
export class NoMatchingActionFoundTransactionError extends TransactionError {
  /**
   * The diff being handled.
   */
  readonly diff: ReturnType<Diff['toJSON']>;

  /**
   * @param message The error message.
   * @param diff The diff no action accepted.
   */
  constructor(message: string, diff: Diff) {
    super(message);

    this.diff = diff.toJSON();

    Object.setPrototypeOf(this, NoMatchingActionFoundTransactionError.prototype);
  }
}

/**
 * Thrown when an overlay action itself throws. Carries the action and the diff it was handling.
 *
 * @group Errors/Transaction
 *
 * @throws When an overlay action fails, such as when a resource it reads is not found.
 */
export class OverlayActionExceptionTransactionError extends TransactionError {
  /**
   * The name of the action class.
   */
  readonly actionClassName: string;

  /**
   * The diff being handled.
   */
  readonly diff: ReturnType<Diff['toJSON']>;

  /**
   * @param message The error message.
   * @param diff The diff the action was handling.
   * @param actionClassName The action that failed.
   */
  constructor(message: string, diff: Diff, actionClassName: string) {
    super(message);

    this.actionClassName = actionClassName;
    this.diff = diff.toJSON();

    Object.setPrototypeOf(this, OverlayActionExceptionTransactionError.prototype);
  }
}

/**
 * Thrown when a resource action itself throws. Carries the action and the diff it was handling, and chains the original error's stack.
 *
 * @group Errors/Transaction
 *
 * @throws When a resource action fails.
 */
export class ResourceActionExceptionTransactionError extends TransactionError {
  /**
   * The name of the action class.
   */
  readonly actionClassName: string;

  /**
   * The diff being handled.
   */
  readonly diff: ReturnType<Diff['toJSON']>;

  /**
   * @param message The error message.
   * @param originalError The error the action threw, whose stack is chained onto this one.
   * @param diff The diff it was handling.
   * @param actionClassName The action that threw.
   */
  constructor(message: string, originalError: Error, diff: Diff, actionClassName: string) {
    super(message);

    this.actionClassName = actionClassName;
    this.diff = diff.toJSON();

    if (originalError.stack) {
      this.stack = `${this.stack}\n\nCaused by: ${originalError.stack}`;
    }

    Object.setPrototypeOf(this, ResourceActionExceptionTransactionError.prototype);
  }
}

/**
 * Thrown when a resource action outruns its {@link IResourceAction.actionTimeoutInMs}.
 *
 * @group Errors/Transaction
 *
 * @throws When a resource action outruns its timeout.
 */
export class ResourceActionTimeoutTransactionError extends TransactionError {
  /**
   * The name of the action class.
   */
  readonly actionClassName: string;

  /**
   * The diff being handled.
   */
  readonly diff: ReturnType<Diff['toJSON']>;

  /**
   * @param message The error message.
   * @param diff The diff the action was handling.
   * @param actionClassName The action that failed.
   */
  constructor(message: string, diff: Diff, actionClassName: string) {
    super(message);

    this.actionClassName = actionClassName;
    this.diff = diff.toJSON();

    Object.setPrototypeOf(this, ResourceActionTimeoutTransactionError.prototype);
  }
}

/**
 * Thrown when a value fails a {@link Validate} constraint. Carries every constraint that failed.
 *
 * @group Errors/Transaction
 *
 * @throws When a value fails a validation constraint.
 */
export class ValidationTransactionError extends TransactionError {
  /**
   * The validation's result: each constraint that failed, with the value it failed on.
   */
  readonly errors: ReturnType<typeof ValidationUtility.validate>;

  /**
   * @param message The error message.
   * @param errors Every constraint that failed.
   */
  constructor(message: string, errors: ReturnType<typeof ValidationUtility.validate>) {
    super(message);

    this.errors = errors;

    Object.setPrototypeOf(this, ValidationTransactionError.prototype);
  }
}

/**
 * Thrown when a commit finds folders whose terraform plan still holds changes, so their apply did not finish.
 *
 * @group Errors/Transaction
 *
 * @throws When a commit that is not partial finds folders whose apply did not finish.
 */
export class PendingModulesTransactionError extends TransactionError {
  /**
   * The ids of the modules whose folders still hold changes.
   */
  readonly moduleIds: string[];

  /**
   * @param message The error message.
   * @param moduleIds The modules whose apply did not finish.
   */
  constructor(message: string, moduleIds: string[]) {
    super(message);

    this.moduleIds = moduleIds;

    Object.setPrototypeOf(this, PendingModulesTransactionError.prototype);
  }
}

/**
 * Thrown when an apply is refused before it starts: it would destroy resources nobody approved, or a
 * folder would not plan, so no one can say what it would destroy.
 *
 * @group Errors/Transaction
 *
 * @throws When an apply that is not auto-approved would destroy resources that were not allowed.
 *
 * @throws When an apply that is not auto-approved has a folder that would not plan.
 */
export class ApplyRefusedTransactionError extends TransactionError {
  /**
   * Why the apply was refused: `destroys` for unapproved destroys, `unplanned` for a folder that would not plan.
   */
  readonly reason: 'destroys' | 'unplanned';

  /**
   * @param message The error message.
   * @param reason Why the apply was refused.
   */
  constructor(message: string, reason: ApplyRefusedTransactionError['reason']) {
    super(message);

    this.reason = reason;

    Object.setPrototypeOf(this, ApplyRefusedTransactionError.prototype);
  }
}

/**
 * Thrown when a validation could not read every folder it was asked to report on.
 *
 * @group Errors/Transaction
 *
 * @throws When a validation could not complete for one or more modules.
 */
export class ValidateFailedTransactionError extends TransactionError {
  /**
   * The ids of the modules the validation could not report on.
   */
  readonly moduleIds: string[];

  /**
   * @param message The error message.
   * @param moduleIds The modules the validation failed for.
   */
  constructor(message: string, moduleIds: string[]) {
    super(message);

    this.moduleIds = moduleIds;

    Object.setPrototypeOf(this, ValidateFailedTransactionError.prototype);
  }
}

/**
 * Thrown when a resource's response is asked for and none was recorded.
 *
 * @group Errors/Transaction
 *
 * @throws When the response of a resource is read before one was recorded.
 */
export class ResponseNotFoundTransactionError extends TransactionError {
  /**
   * The id of the resource that has no recorded response.
   */
  readonly resourceId: string;

  /**
   * @param message The error message.
   * @param resourceId The resource whose response was asked for.
   */
  constructor(message: string, resourceId: string) {
    super(message);

    this.resourceId = resourceId;

    Object.setPrototypeOf(this, ResponseNotFoundTransactionError.prototype);
  }
}

/**
 * Thrown when octo cannot tell which renamed node became which: several nodes of one kind under the
 * same parents were renamed in one run, or one was renamed while another of its kind was added or
 * removed. Renaming one per commit settles it. Where the `uniqueBy` values of sibling resources changed
 * together, a value was built from a renamed node: name the resource it came from as
 * `{ parent: '<resource name>' }` instead, so the siblings move with it.
 *
 * @group Errors/Transaction
 *
 * @throws When more than one node of a kind under the same parents is renamed, added or removed in a
 * run that also renames one of them.
 */
export class RenameTransactionError extends TransactionError {
  /**
   * The nodes this run gained, each named by its kind and label and those of the nodes it sits under.
   */
  readonly appeared: string[];

  /**
   * The nodes this run no longer has, named as `appeared` is.
   */
  readonly gone: string[];

  /**
   * @param message The error message.
   * @param gone The nodes this run no longer has.
   * @param appeared The nodes this run gained.
   */
  constructor(message: string, gone: string[], appeared: string[]) {
    super(
      `${message.slice(0, -1)}: ${gone.map((g) => `"${g}"`).join(', ')} became ${appeared.map((a) => `"${a}"`).join(', ')}! ` +
        'Where uniqueBy values changed together, name what built them as { parent }!',
    );

    this.appeared = appeared;
    this.gone = gone;

    Object.setPrototypeOf(this, RenameTransactionError.prototype);
  }
}
