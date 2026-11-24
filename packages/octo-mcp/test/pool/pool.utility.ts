/**
 * Works through a queue a few items at a time.
 */
export class PoolUtility {
  /**
   * Calls `work` on each item of `queue`, `concurrency` at a time, taking items off the front of `queue` until it is
   * empty; `work` may empty `queue` to stop the rest.
   */
  static async run<Item>(queue: Item[], concurrency: number, work: (item: Item) => Promise<void>): Promise<void> {
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          await work(next);
        }
      }),
    );
  }
}
