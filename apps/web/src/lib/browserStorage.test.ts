import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSafeStorage, localStore } from './browserStorage';
import { consumeLangParam } from './resolve-language';

/**
 * Issue #845 (Sentry): a browser that refuses storage threw a SecurityError from
 * LanguageProvider's first render, so the whole app failed to open for that visitor.
 */
function refusingWindowStorage() {
  const refuse = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  };
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
  Object.defineProperty(window, 'localStorage', { configurable: true, get: refuse });
  return () => {
    if (original) Object.defineProperty(window, 'localStorage', original);
  };
}

describe('issue #845: storage refused by the browser', () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });

  it('localStore never throws when touching window.localStorage throws', () => {
    restore = refusingWindowStorage();
    expect(() => localStore.getItem('language')).not.toThrow();
    expect(localStore.getItem('nothing-here')).toBeNull();
    localStore.setItem('language', 'he');
    // kept for this visit even though the browser refused to save it
    expect(localStore.getItem('language')).toBe('he');
    localStore.removeItem('language');
    expect(localStore.getItem('language')).toBeNull();
    expect(() => localStore.keys()).not.toThrow();
  });

  it('a full store (setItem throws) keeps the value for this visit', () => {
    const store = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => undefined,
      key: () => null,
      length: 0,
    } as unknown as Storage;
    const safe = createSafeStorage(() => store);
    safe.setItem('k', 'v');
    expect(safe.getItem('k')).toBe('v');
  });

  it('uses the real browser store when it works', () => {
    const safe = createSafeStorage(() => window.localStorage);
    safe.setItem('browser-storage-test', '1');
    expect(window.localStorage.getItem('browser-storage-test')).toBe('1');
    expect(safe.keys()).toContain('browser-storage-test');
    safe.removeItem('browser-storage-test');
    expect(window.localStorage.getItem('browser-storage-test')).toBeNull();
  });

  it('?lang= links still work with storage refused', () => {
    restore = refusingWindowStorage();
    const replaceState = vi.fn();
    const lang = consumeLangParam({
      location: { href: 'https://studio.example/classes?lang=he' },
      history: { state: null, replaceState },
    });
    expect(lang).toBe('he');
    expect(replaceState).toHaveBeenCalledWith(null, '', '/classes');
  });
});
