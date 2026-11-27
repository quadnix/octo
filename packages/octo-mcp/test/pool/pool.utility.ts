/**
 * Works through a list of items a few at a time.
 */
export class PoolUtility {
  /**
   * Calls `work` on each of `items` in order, `concurrency` at a time, with the slot from 0 to `concurrency - 1` that
   * runs it: a slot works one item at a time, so what a slot holds is never shared by two items at once. When `work`
   * answers `false`, no further item is started; those already started finish.
   */
  static async run<Item>(
    items: Item[],
    concurrency: number,
    work: (item: Item, slot: number) => Promise<boolean | void>,
  ): Promise<void> {
    let next = 0;
    let stopped = false;
    await Promise.all(
      Array.from({ length: concurrency }, async (_, slot) => {
        while (!stopped && next < items.length) {
          if ((await work(items[next++], slot)) === false) {
            stopped = true;
          }
        }
      }),
    );
  }
}
