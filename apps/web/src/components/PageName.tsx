import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTenant } from '@/hooks/useTenant';
import { studioTabTitle } from '@/lib/studioFavicon';

/** The open page's main heading: what it says, and what the browser tab may say. */
function pageHeading(): { heading: string; tab: string } | null {
  const headings = Array.from(document.querySelectorAll<HTMLElement>('main h1')).filter(
    // "…" while a name loads is not a title yet.
    (h) => !h.closest('[hidden]') && /[\p{L}\d]/u.test(h.textContent ?? ''),
  );
  // On an area's tab page the page's own heading steps aside for the one above the tabs.
  const own = headings.find((h) => h.closest('[data-owns-title]')) ?? headings[0];
  if (!own) return null;
  const heading = (own.textContent ?? '').replace(/\s+/g, ' ').trim();
  // A page titled with a person's name says what kind of page it is instead (data-tab-name): tabs
  // and browser history are seen by others.
  return { heading, tab: own.dataset.tabName || heading };
}

/**
 * Names each page: the browser tab reads "Finance · Studio name", so tabs, history and bookmarks
 * can be told apart, and a screen reader says the new page's name when a link opens one (the page
 * changes without a reload, so nothing else would).
 */
export function PageName() {
  const studio = studioTabTitle(useTenant());
  const { pathname } = useLocation();
  const [said, setSaid] = useState('');
  const firstPath = useRef(pathname);
  const toSay = useRef(false);

  useEffect(() => {
    toSay.current = pathname !== firstPath.current;
    // Coming back to the first page is a change too.
    firstPath.current = '';
  }, [pathname]);

  useEffect(() => {
    let waiting = 0;
    const read = () => {
      waiting = 0;
      const page = pageHeading();
      document.title = page && page.tab !== studio ? `${page.tab} · ${studio}` : studio;
      if (page && toSay.current) {
        toSay.current = false;
        setSaid(page.heading);
      }
    };
    read();
    const watcher = new MutationObserver(() => {
      waiting ||= window.setTimeout(read, 150);
    });
    watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => {
      watcher.disconnect();
      window.clearTimeout(waiting);
    };
  }, [studio, pathname]);

  return (
    <p className="sr-only" aria-live="polite">
      {said}
    </p>
  );
}
