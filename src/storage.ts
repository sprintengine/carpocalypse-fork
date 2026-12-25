type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What a page can keep in the browser. Where the browser refuses, this lasts only until the page closes, and nothing breaks. */
export function shelf(find: () => Storage | null): Shelf {
  let real: Storage | null = null;
  try {
    real = find();
    // Some browsers hand out one that is full or closed, and only say so when something goes in.
    real!.setItem('room', ' '.repeat(1000));
    real!.removeItem('room');
    return real!;
  } catch {
    const kept = new Map<string, string | null>();
    return {
      // What an earlier visit has kept can still be read when there is only no room for more.
      getItem: (k) => (kept.has(k) ? kept.get(k)! : real?.getItem(k) ?? null),
      setItem: (k, v) => void kept.set(k, String(v)),
      removeItem: (k) => void kept.set(k, null),
    };
  }
}

/** Gives the page a shelf that always works. Call this before anything reads what was kept. */
export function keepAnyway(): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    const value = shelf(() => window[name]);
    if (!(value instanceof Storage)) Object.defineProperty(window, name, { value, configurable: true });
  }
}
