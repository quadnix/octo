import type { UnknownOverlay } from '../app.type.js';
import type { IModel } from '../models/model.interface.js';
import type { BaseOverlaySchema } from './overlay.schema.js';

/**
 * @internal
 */
export interface IOverlay<S extends BaseOverlaySchema, T extends UnknownOverlay> extends IModel<S, T> {}
