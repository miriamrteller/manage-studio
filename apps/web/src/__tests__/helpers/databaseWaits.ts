/**
 * Counts how many times in a row server code waits for the database. Reads asked for together are
 * one wait; a read that needs the answer of another is one more. Each wait is a full trip to the
 * database and back, so this number, not the number of reads, is what makes a request slow.
 */
type Service = { from: (table: string) => object };

export function countDatabaseWaits<T extends Service>(service: T) {
  let waits = 0;
  let asked: (() => void)[] = [];

  /** Holds a read until nothing else is left to ask, then answers all of them as one wait. */
  const nextWait = () =>
    new Promise<void>((resolve) => {
      asked.push(resolve);
      if (asked.length > 1) return;
      setTimeout(() => {
        waits += 1;
        const answered = asked;
        asked = [];
        for (const answer of answered) answer();
      }, 0);
    });

  const wrap = (builder: object): object =>
    new Proxy(builder, {
      get(target, key) {
        const value = (target as Record<string | symbol, unknown>)[key];
        if (typeof value !== 'function') return value;
        if (key === 'then') {
          return (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            nextWait()
              .then(() => target as PromiseLike<unknown>)
              .then(resolve, reject);
        }
        if (key === 'single' || key === 'maybeSingle') {
          return () => nextWait().then(() => (value as () => unknown).call(target));
        }
        return (...args: unknown[]) => wrap((value as (...a: unknown[]) => object).apply(target, args));
      },
    });

  return {
    service: { ...service, from: (table: string) => wrap(service.from(table)) } as T,
    waits: () => waits,
  };
}
