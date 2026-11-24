/**
 * Works through a list of items a few at a time.
 */
export class PoolUtility {
  /**
   * Calls `work` on each of `items` in order, `concurrency` at a time. When `work` answers `false`, no further item is
   * started; those already started finish.
   */
  static async run<Item>(
    items: Item[],
    concurrency: number,
    work: (item: Item) => Promise<boolean | void>,
  ): Promise<void> {
    let next = 0;
    let stopped = false;
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (!stopped && next < items.length) {
          if ((await work(items[next++])) === false) {
            stopped = true;
          }
        }
      }),
    );
  }
}
