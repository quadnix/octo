/**
 * Says where an entry came from, for every entry the agent reads that is not octo's own shipped knowledge.
 */
export class ProvenanceUtility {
  /**
   * Where the entry at `address` came from: the user's code, an installed library, or the project's state. `undefined`
   * for octo's own docs.
   */
  static of(address: string): string | undefined {
    if (address.startsWith('project:')) {
      return 'from this project';
    }
    if (address.startsWith('package:')) {
      return `from package ${address.slice('package:'.length).split('#')[0]}`;
    }
    if (/^(archive|graph|rule|run):/.test(address)) {
      return "from this project's state";
    }
    return undefined;
  }
}
