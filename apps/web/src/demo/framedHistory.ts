/**
 * Inside the website's "Try it" window, the example studio's page changes don't go into the
 * browser's history.
 *
 * A frame's page changes share one history with the page around it. So every page the visitor
 * opened in the example studio was a step the phone's Back button walked through first: Back
 * moved around inside the example instead of closing it, and the website's own Close, which
 * takes its one history step back, moved the hidden example back a page instead. When framed,
 * each page change replaces the current entry, so the history holds only the website's page
 * and the window's one entry, and Back closes the window.
 */
interface NavigateEventLike extends Event {
  navigationType: string;
  cancelable: boolean;
  destination: { url: string; sameDocument: boolean };
}
interface NavigationLike {
  addEventListener(type: 'navigate', listener: (e: NavigateEventLike) => void): void;
  navigate(url: string, options: { history: 'replace' }): unknown;
}

export function keepFramedHistoryInPlace(win: Window = window): void {
  if (win.self === win.top) return;
  // The app's own links and redirects (React Router): a push becomes a replace.
  const { history } = win;
  history.pushState = (state: unknown, unused: string, url?: string | URL | null) =>
    history.replaceState(state, unused, url);
  // Plain links and `location.hash = …`, where the browser can tell us (Navigation API).
  const navigation = (win as Window & { navigation?: NavigationLike }).navigation;
  navigation?.addEventListener('navigate', (e) => {
    if (e.navigationType !== 'push' || !e.destination.sameDocument || !e.cancelable) return;
    e.preventDefault();
    navigation.navigate(e.destination.url, { history: 'replace' });
  });
}

/** Opens a page of the example studio without adding a history step (also in browsers without the Navigation API). */
export function goToHash(hash: string, win: Window = window): void {
  const target = hash.startsWith('#') ? hash : `#${hash}`;
  if (win.location.hash === target) return;
  win.location.replace(target);
}
