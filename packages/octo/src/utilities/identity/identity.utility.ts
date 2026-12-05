import { NodeType, type UnknownModel, type UnknownOverlay } from '../../app.type.js';
import { RenameTransactionError } from '../../errors/index.js';
import type { ANode } from '../../functions/node/node.abstract.js';
import { StringUtility } from '../string/string.utility.js';
import type { IdentityPart } from './identity.type.js';

/**
 * Builds the identity of models, overlays and resources, and pairs the identities of two runs.
 *
 * @internal
 */
export class IdentityUtility {
  /**
   * Names a part for a message: its kind and label, then those of its first parent, and so on up.
   */
  static describe(part: IdentityPart): string {
    const segments: string[] = [];
    for (let current: IdentityPart | undefined = part; current; current = current.parents[0]) {
      const kind = current.kind.slice(current.kind.lastIndexOf('/') + 1);
      segments.push(current.label === '' ? kind : `${kind}=${current.label}`);
    }
    return segments.join(',');
  }

  /**
   * The id of a resource or overlay of the given name with the given identity.
   */
  static id(nodeName: string, part: IdentityPart): string {
    return `${nodeName}-${IdentityUtility.key(part).substring(0, 8)}`;
  }

  /**
   * A hash naming a part and everything it sits under. Two parts share it only when they are the same.
   */
  static key(part: IdentityPart): string {
    return IdentityUtility.keyOf(
      part,
      part.parents.map((p) => IdentityUtility.key(p)),
    );
  }

  /**
   * The identity part of a model or overlay: an overlay's own, or a model's kind and key under the parts
   * of the models it sits under.
   */
  static ofNode(node: UnknownModel | UnknownOverlay): IdentityPart {
    const nodeClass = node.constructor as typeof ANode;
    if (nodeClass.NODE_TYPE === NodeType.OVERLAY) {
      return (node as UnknownOverlay).identity;
    }

    // A model's context starts with its own `<name>=<key>` segment.
    const ownSegment = node.getContext().split(',')[0];
    const parents = Object.values(node.getParents())
      .flat()
      .map((d) => IdentityUtility.ofNode(d.to as UnknownModel));
    return { kind: nodeClass.NODE_NAME, label: ownSegment.slice(ownSegment.indexOf('=') + 1), parents };
  }

  /**
   * Pairs each identity of the last run that this run no longer has with the identity of this run that
   * took its place, and returns each pair by their keys.
   *
   * Parts are settled from the root down. Under parents already settled, a part of the last run is
   * the part of this run it becomes once its renamed parents are renamed. Otherwise, of the parts one
   * kind and location left and gained under the same parents, one left and one gained are a rename.
   *
   * @throws {@link RenameTransactionError} When parts of one kind under the same parents were renamed
   * more than one at a time, or one was renamed while another was added or removed.
   */
  static pair(oldIdentities: IdentityPart[], newIdentities: IdentityPart[]): Map<string, string> {
    const oldParts = IdentityUtility.collect(oldIdentities);
    const newParts = IdentityUtility.collect(newIdentities);
    const renames = new Map<string, string>();
    const claimed = new Set<string>();

    const gone = [...oldParts].filter(([key]) => !newParts.has(key));
    const appeared = [...newParts].filter(([key]) => !oldParts.has(key));
    const maxDepth = Math.max(-1, ...[...gone, ...appeared].map(([, { depth }]) => depth));

    for (let depth = 0; depth <= maxDepth; depth++) {
      // A part whose renamed parents make it a part of this run is that part.
      const unsettled: { key: string; parentKeys: string[]; part: IdentityPart }[] = [];
      for (const [key, { part }] of gone.filter(([, entry]) => entry.depth === depth)) {
        const parentKeys = part.parents.map((p) => {
          const parentKey = IdentityUtility.key(p);
          return renames.get(parentKey) ?? parentKey;
        });
        const renamedKey = IdentityUtility.keyOf(part, parentKeys);
        if (newParts.has(renamedKey) && !oldParts.has(renamedKey) && !claimed.has(renamedKey)) {
          renames.set(key, renamedKey);
          claimed.add(renamedKey);
        } else {
          unsettled.push({ key, parentKeys, part });
        }
      }

      // Group what is left by kind, location and parents.
      const groups = new Map<string, { appeared: [string, IdentityPart][]; gone: [string, IdentityPart][] }>();
      const groupOf = (part: IdentityPart, parentKeys: string[]): { appeared: any[]; gone: any[] } => {
        const groupKey = StringUtility.deterministicHash([part.kind, part.location ?? null, [...parentKeys].sort()]);
        if (!groups.has(groupKey)) {
          groups.set(groupKey, { appeared: [], gone: [] });
        }
        return groups.get(groupKey)!;
      };
      for (const { key, parentKeys, part } of unsettled) {
        groupOf(part, parentKeys).gone.push([key, part]);
      }
      for (const [key, { part }] of appeared.filter(([k, entry]) => entry.depth === depth && !claimed.has(k))) {
        groupOf(
          part,
          part.parents.map((p) => IdentityUtility.key(p)),
        ).appeared.push([key, part]);
      }

      // One part left and one gained is a rename; more than one on either side cannot be told apart.
      for (const group of groups.values()) {
        if (group.gone.length === 0 || group.appeared.length === 0) {
          continue;
        }
        if (group.gone.length > 1 || group.appeared.length > 1) {
          throw new RenameTransactionError(
            'Rename one node of a kind at a time!',
            group.gone.map(([, part]) => IdentityUtility.describe(part)),
            group.appeared.map(([, part]) => IdentityUtility.describe(part)),
          );
        }
        renames.set(group.gone[0][0], group.appeared[0][0]);
        claimed.add(group.appeared[0][0]);
      }
    }

    return renames;
  }

  /**
   * Every value at a dot path through an object, with `[]` after a key holding an array, skipping a
   * branch with no value.
   */
  static valuesAt(subject: object, path: string): unknown[] {
    let values: unknown[] = [subject];
    for (const segment of path.split('.')) {
      const isArray = segment.endsWith('[]');
      const key = isArray ? segment.slice(0, -2) : segment;
      values = values.flatMap((value) => {
        const child = (value as Record<string, unknown> | undefined)?.[key];
        if (child === undefined || child === null) {
          return [];
        }
        return isArray ? (child as unknown[]) : [child];
      });
    }
    return values;
  }

  /**
   * Every part under the given identities, themselves included, by key, with its depth below the root.
   */
  private static collect(identities: IdentityPart[]): Map<string, { depth: number; part: IdentityPart }> {
    const parts = new Map<string, { depth: number; part: IdentityPart }>();
    const visit = (part: IdentityPart): number => {
      const key = IdentityUtility.key(part);
      const existing = parts.get(key);
      if (existing) {
        return existing.depth;
      }
      const depth = Math.max(-1, ...part.parents.map(visit)) + 1;
      parts.set(key, { depth, part });
      return depth;
    };
    identities.forEach(visit);
    return parts;
  }

  /**
   * The key of a part with the given parent keys.
   */
  private static keyOf(part: IdentityPart, parentKeys: string[]): string {
    return StringUtility.deterministicHash([part.kind, part.location ?? null, part.label, [...parentKeys].sort()]);
  }
}
