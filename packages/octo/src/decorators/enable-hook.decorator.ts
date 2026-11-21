import { CommitHook } from '../functions/hook/commit.hook.js';

const hooks = { CommitHook };

/**
 * A `@EnableHook` is a method decorator to enable registration of hooks.
 *
 * @example
 * ```ts
 * @EnableHook('CommitHook')
 * async commitTransaction(): Promise<void> { ... }
 * ```
 *
 * @group Decorators
 *
 * @internal
 *
 * @param hook - The hook to enable; only `CommitHook` exists.
 *
 * @returns The decorated method.
 *
 * @see Definition of [Hooks](/docs/techniques/hooks).
 */
export function EnableHook(
  hook: keyof typeof hooks,
): (target: any, propertyKey: string, descriptor: PropertyDescriptor) => void {
  return function (_target: any, _propertyKey: string, descriptor: PropertyDescriptor) {
    hooks[hook].getInstance().registrar(descriptor);
  };
}
