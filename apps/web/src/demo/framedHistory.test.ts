import { describe, expect, it, vi } from 'vitest';
import { goToHash, keepFramedHistoryInPlace } from './framedHistory';

// Bug (27 Dec 2026): on a phone the example studio couldn't be closed with Back. Every page
// opened inside it was added to the browser's history, which a frame shares with the website,
// so Back walked through the example's pages instead of closing the window.
describe("the example studio's pages stay out of the history when framed", () => {
  function fakeWindow(framed: boolean) {
    const listeners: ((e: unknown) => void)[] = [];
    const replaceState = vi.fn();
    const pushState = vi.fn();
    const navigation = {
      addEventListener: (_type: string, fn: (e: unknown) => void) => listeners.push(fn),
      navigate: vi.fn(),
    };
    const top = {};
    const win = {
      history: { pushState, replaceState },
      navigation,
      location: { hash: '#/admin', replace: vi.fn() },
      top: framed ? top : undefined,
    } as unknown as Window & { navigation: typeof navigation };
    (win as unknown as { self: unknown }).self = win;
    if (!framed) (win as unknown as { top: unknown }).top = win;
    return { win, listeners, replaceState, pushState, navigation };
  }

  it('turns the app’s own page changes into replacements', () => {
    const { win, replaceState, pushState } = fakeWindow(true);
    keepFramedHistoryInPlace(win);
    win.history.pushState({ a: 1 }, '', '#/admin/clients');
    expect(pushState).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenCalledWith({ a: 1 }, '', '#/admin/clients');
  });

  it('turns links and location.hash changes into replacements where the browser allows', () => {
    const { win, listeners, navigation } = fakeWindow(true);
    keepFramedHistoryInPlace(win);
    const preventDefault = vi.fn();
    const url = 'https://opalswift.com/try/dance/index.html#/enrol';
    listeners[0]({ navigationType: 'push', cancelable: true, destination: { url, sameDocument: true }, preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(navigation.navigate).toHaveBeenCalledWith(url, { history: 'replace' });
    // Already a replacement, or leaving the page: left alone.
    listeners[0]({ navigationType: 'replace', cancelable: true, destination: { url, sameDocument: true }, preventDefault: vi.fn() });
    listeners[0]({ navigationType: 'push', cancelable: true, destination: { url, sameDocument: false }, preventDefault: vi.fn() });
    expect(navigation.navigate).toHaveBeenCalledTimes(1);
  });

  it('leaves the history alone when the example is opened on its own', () => {
    const { win, listeners, pushState } = fakeWindow(false);
    const original = win.history.pushState;
    keepFramedHistoryInPlace(win);
    expect(win.history.pushState).toBe(original);
    expect(listeners).toHaveLength(0);
    expect(pushState).not.toHaveBeenCalled();
  });

  it('opens the example’s pages by replacing, not adding', () => {
    const { win } = fakeWindow(true);
    goToHash('/admin/classes', win);
    expect(win.location.replace).toHaveBeenCalledWith('#/admin/classes');
    goToHash('#/admin', win);
    expect(win.location.replace).toHaveBeenCalledTimes(1);
  });
});
