/**
 * Reads the grammar of an address: `kind:id`, optionally followed by `#fragment`, such as `run:<commandId>#report`.
 * A docs-site path has no kind.
 */
export class AddressUtility {
  /**
   * An address in its parts: `base` is the address without its fragment, `id` what follows the kind, and `kind` and
   * `fragment` are absent where the address has none.
   */
  static parse(address: string): { base: string; fragment?: string; id: string; kind?: string } {
    const hash = address.indexOf('#');
    const base = hash < 0 ? address : address.slice(0, hash);
    const colon = base.indexOf(':');
    return {
      base,
      ...(hash < 0 ? {} : { fragment: address.slice(hash + 1) }),
      id: base.slice(colon + 1),
      ...(colon < 0 ? {} : { kind: base.slice(0, colon) }),
    };
  }
}
