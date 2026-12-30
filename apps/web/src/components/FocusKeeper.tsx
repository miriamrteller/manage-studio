import { useEffect } from 'react';
import { boxOf, placeFocus } from '@/lib/focusPlace';

/**
 * Keeps a keyboard user's place on the page. When the button they just pressed goes away (Edit
 * turns into a form, a row is deleted) or is switched off while it saves, the browser forgets
 * where they were and they start again from the top. This puts them back: on the same button once
 * it works again, otherwise on the part of the page it was in. Mouse and touch are left alone.
 */
export function FocusKeeper() {
  useEffect(() => {
    let byKeyboard = false;
    let last: HTMLElement | null = null;
    // What the last control sat in, nearest first, read while it was still on the page.
    let around: HTMLElement[] = [];
    // The same, for the last control outside any box: where to go when a box closes.
    let pageAround: HTMLElement[] = [];
    let waiting = 0;

    const onKey = () => {
      byKeyboard = true;
    };
    const onPointer = () => {
      byKeyboard = false;
    };
    const onFocus = (event: FocusEvent) => {
      const at = event.target;
      if (!(at instanceof HTMLElement) || at === document.body) return;
      last = at;
      around = [];
      for (let up = at.parentElement; up && up !== document.body; up = up.parentElement) around.push(up);
      if (!boxOf(at)) pageAround = [at, ...around];
    };
    const lost = () => !document.activeElement || document.activeElement === document.body;
    const putBack = (patient: boolean) => {
      waiting = 0;
      if (!byKeyboard || !last || !lost()) return;
      // Switched off while it saves: wait a little for it to work again.
      if (patient && last.isConnected && last.matches(':disabled')) {
        waiting = window.setTimeout(() => putBack(false), 1500);
        return;
      }
      const main = document.querySelector<HTMLElement>('main');
      for (const place of [last, ...around, ...pageAround, ...(main ? [main] : [])]) {
        if (place.isConnected && !place.matches(':disabled') && placeFocus(place)) return;
      }
    };
    const watcher = new MutationObserver(() => {
      if (!byKeyboard || !last || !lost()) return;
      // Asked again each time the page changes, so a button that works again gets its place back
      // at once; and a moment for the page's own code to choose a place first.
      window.clearTimeout(waiting);
      waiting = window.setTimeout(() => putBack(true), 80);
    });

    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    document.addEventListener('focusin', onFocus);
    watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'open', 'hidden'] });
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      document.removeEventListener('focusin', onFocus);
      watcher.disconnect();
      window.clearTimeout(waiting);
    };
  }, []);
  return null;
}
