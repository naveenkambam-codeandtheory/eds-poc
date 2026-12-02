/** Run fn over items with bounded concurrency; stops scheduling when signal aborts. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>, signal?: AbortSignal): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length && !signal?.aborted) {
      const i = next; next += 1;
      // eslint-disable-next-line no-await-in-loop
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Serialises calls per key with a minimum gap, to avoid hammering a single (external) host. */
export class HostThrottle {
  private tails = new Map<string, Promise<void>>();

  constructor(private gapMs: number) {}

  run<T>(host: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(host) ?? Promise.resolve();
    const result = prev.then(fn);
    this.tails.set(host, result.then(() => new Promise<void>((r) => { setTimeout(r, this.gapMs); }), () => new Promise<void>((r) => { setTimeout(r, this.gapMs); })));
    return result;
  }
}
