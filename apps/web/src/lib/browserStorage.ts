/**
 * The only way the app reads or writes browser storage (localStorage / sessionStorage).
 *
 * Why: a browser can refuse storage outright. Chrome and Safari with cookies blocked,
 * some in-app browsers and some private modes throw a `SecurityError` as soon as the
 * page touches `window.localStorage`, even before getItem. On 24 Dec 2026 that error
 * came from LanguageProvider's first render (issue #845), and LanguageProvider wraps
 * the whole app, so that visitor got no app at all: no sign-in, no booking, no payment.
 *
 * These stores never throw. When the browser refuses storage (or it is full), the
 * value is kept in memory for this visit instead, so every page still works. It just
 * isn't remembered after a reload.
 *
 * `browser-storage-guard.test.ts` keeps direct `localStorage` / `sessionStorage` use
 * out of the app: use `localStore` / `sessionStore` from here. Only this file, the demo
 * set-up and tests touch browser storage directly.
 */

export interface SafeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Every key currently stored (browser storage, or this visit's memory copy). */
  keys(): string[];
}

type StorageKind = 'localStorage' | 'sessionStorage';

/** The browser's store, or null when it is missing or refused. Reading the property itself can throw. */
function browserStore(kind: StorageKind): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window[kind] ?? null;
  } catch {
    return null;
  }
}

export function createSafeStorage(getStore: () => Storage | null): SafeStorage {
  // Holds only what the browser refused to save (blocked or full), and is dropped once
  // the browser saves that key, so it doesn't hide changes made in browser storage itself.
  const memory = new Map<string, string>();
  return {
    getItem(key) {
      try {
        const store = getStore();
        const value = store?.getItem(key) ?? null;
        if (value !== null) return value;
      } catch {
        /* refused: fall back to this visit's copy */
      }
      return memory.get(key) ?? null;
    },
    setItem(key, value) {
      try {
        const store = getStore();
        if (store) {
          store.setItem(key, value);
          memory.delete(key);
          return;
        }
      } catch {
        /* refused or full: the memory copy serves this visit */
      }
      memory.set(key, value);
    },
    removeItem(key) {
      memory.delete(key);
      try {
        getStore()?.removeItem(key);
      } catch {
        /* refused: nothing stored there to remove */
      }
    },
    keys() {
      const all = new Set(memory.keys());
      try {
        const store = getStore();
        if (store) {
          for (let i = 0; i < store.length; i++) {
            const key = store.key(i);
            if (key !== null) all.add(key);
          }
        }
      } catch {
        /* refused: memory keys only */
      }
      return [...all];
    },
  };
}

export const localStore: SafeStorage = createSafeStorage(() => browserStore('localStorage'));
export const sessionStore: SafeStorage = createSafeStorage(() => browserStore('sessionStorage'));
