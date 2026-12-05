import { Schema } from '../functions/schema/schema.js';
import type { IdentityPart } from '../utilities/identity/identity.type.js';
import type { BaseAnchorSchema } from './anchor.schema.js';

/**
 * The schema every overlay schema extends.
 *
 * An overlay schema narrows `properties` to the fields the overlay carries.
 *
 * @example
 * ```ts
 * export class MyOverlaySchema extends BaseOverlaySchema {
 *   override properties = Schema<{ subnetName: string }>();
 * }
 * ```
 *
 * @group Overlays
 */
export class BaseOverlaySchema {
  /**
   * The anchors this overlay was built from, i.e. the models it joins.
   */
  anchors = Schema<BaseAnchorSchema[]>();

  /**
   * What the overlay is: its kind and the values it is distinguished by, under the identities of the
   * models it was constructed with. Octo sets it.
   */
  identity = Schema<IdentityPart>();

  /**
   * The ID of the overlay, unique across the infrastructure: its node name, followed by a hash of its
   * `identity`.
   */
  overlayId = Schema<string>();

  /**
   * The properties of the overlay.
   */
  properties = Schema<{ [key: string]: unknown }>();
}
