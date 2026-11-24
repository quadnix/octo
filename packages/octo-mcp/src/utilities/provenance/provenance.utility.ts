import { AddressUtility } from '../address/address.utility.js';

/**
 * Says where an entry came from, for every entry the agent reads that is not octo's own shipped knowledge.
 */
export class ProvenanceUtility {
  /**
   * Where the entry at `address` came from: the user's code, an installed library, or the project's state. `undefined`
   * for octo's own docs.
   */
  static of(address: string): string | undefined {
    const { id, kind } = AddressUtility.parse(address);
    if (kind === 'project') {
      return 'from this project';
    }
    if (kind === 'package') {
      return `from package ${id}`;
    }
    if (kind && ['archive', 'graph', 'rule', 'run'].includes(kind)) {
      return "from this project's state";
    }
    return undefined;
  }
}
