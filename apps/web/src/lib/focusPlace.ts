/** Where the keyboard's place can go inside a box: everything a Tab press would stop at. */
export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

const BOX = '[role="dialog"], [role="alertdialog"], dialog';

/** The box (pop-up) an element sits in, or null when it is on the page itself. */
export function boxOf(element: Element | null): Element | null {
  return element?.closest(BOX) ?? null;
}

/**
 * Moves the keyboard's place to an element, a control or not, without scrolling. False when it
 * can't go there (the element is hidden or switched off).
 */
export function placeFocus(element: HTMLElement): boolean {
  element.focus({ preventScroll: true });
  if (document.activeElement === element) return true;
  if (element.hasAttribute('tabindex')) return false;
  const leave = () => {
    element.removeAttribute('tabindex');
    delete element.dataset.focusPlace;
  };
  element.setAttribute('tabindex', '-1');
  element.dataset.focusPlace = '';
  element.focus({ preventScroll: true });
  if (document.activeElement !== element) {
    leave();
    return false;
  }
  element.addEventListener('blur', leave, { once: true });
  return true;
}

/** Keeps Tab going round inside a box instead of out into the page behind it. */
export function trapTab(box: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== 'Tab') return;
  const stops = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (stops.length === 0) {
    event.preventDefault();
    return;
  }
  const first = stops[0];
  const last = stops[stops.length - 1];
  const at = document.activeElement;
  if (event.shiftKey && (at === first || at === box)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && at === last) {
    event.preventDefault();
    first.focus();
  }
}
