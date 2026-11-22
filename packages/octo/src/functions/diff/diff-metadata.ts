import type {
  ActionInputs,
  ActionOutputs,
  IUnknownModelAction,
  IUnknownResourceAction,
  UnknownNode,
} from '../../app.type.js';
import { NoMatchingActionFoundTransactionError } from '../../errors/index.js';
import type { Diff, DiffAction } from './diff.js';

/**
 * A {@link Diff} paired with the actions that will apply it, and the order they run in.
 *
 * A transaction is a list of these, so this is the shape you read when inspecting what a run did -
 * in an event payload, or in a test.
 *
 * @group Functions/Diff
 */
export class DiffMetadata {
  /**
   * The diff's action: `add`, `delete`, `replace` or `update`.
   */
  readonly action: DiffAction;

  /**
   * The actions that apply the diff, in the order they run.
   */
  readonly actions: IUnknownModelAction[] | IUnknownResourceAction[];

  /**
   * Whether the actions have run.
   */
  applied: boolean;

  /**
   * The level the diff applies at: the diffs of one level run together, after every lower level. `-1`
   * until the transaction orders it.
   */
  applyOrder: number;

  /**
   * The diff itself.
   */
  readonly diff: Diff;

  /**
   * The field of the node that changed.
   */
  readonly field: string;

  /**
   * What the actions receive: the module's inputs and metadata, and the models, overlays and resources
   * they asked for.
   */
  readonly inputs: ActionInputs = { inputs: {}, metadata: {}, models: {}, overlays: {}, resources: {} };

  /**
   * The node that changed.
   */
  readonly node: UnknownNode;

  /**
   * The resources the actions produced, by resource id.
   */
  readonly outputs: ActionOutputs = {};

  /**
   * The changed value: for most diffs the node or the value of `field`.
   */
  readonly value: unknown;

  /**
   * @param diff The change this metadata is about.
   * @param actions The actions that will apply it.
   * @throws {@link NoMatchingActionFoundTransactionError} If no action was given.
   */
  constructor(diff: Diff, actions: IUnknownModelAction[] | IUnknownResourceAction[]) {
    if (!actions?.length) {
      throw new NoMatchingActionFoundTransactionError('No matching action given for diff!', diff);
    }

    this.actions = actions;
    this.applied = false;
    this.applyOrder = -1;

    this.diff = diff;
    this.action = diff.action;
    this.field = diff.field;
    this.node = diff.node;
    this.value = diff.value;
  }

  /**
   * Overrides JSON.serialize() to output a more succinct model of diff-metadata.
   *
   * @internal
   */
  toJSON(): ReturnType<Diff['toJSON']> {
    return this.diff.toJSON();
  }

  /**
   * @internal
   */
  updateInputs(inputs: ActionInputs): void {
    Object.assign(this.inputs, inputs);
  }

  /**
   * @internal
   */
  updateOutputs(outputs: ActionOutputs): void {
    Object.assign(this.outputs, outputs);
  }
}
