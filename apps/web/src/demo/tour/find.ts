/** Finding the thing to press by the words the app shows, in the app's own language. */
import i18n from '@/i18n/i18n';
import { BASE_NAMESPACE } from '@/i18n/verticalNamespace';
import { getTour } from './engine';

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** The app's own words for a key, in the language on screen, in this studio's wording. */
export function words(key: string, values?: Record<string, string>): string {
  const overlay = getTour()?.namespace;
  return norm(i18n.t(key, { ...values, ns: overlay ? [overlay, BASE_NAMESPACE] : BASE_NAMESPACE }));
}

function isShown(el: Element) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** The first shown element matching `selector` whose text is `text` (or starts with it, with `prefix`). */
export function byText(selector: string, text: string, opts: { prefix?: boolean; within?: ParentNode | null } = {}): Element | null {
  const root = opts.within ?? document;
  if (!root || !text) return null;
  for (const el of root.querySelectorAll(selector)) {
    const t = norm(el.textContent);
    if ((opts.prefix ? t.startsWith(text) : t === text) && isShown(el)) return el;
  }
  return null;
}

/** The first shown element matching `selector`. */
export function shown(selector: string, within: ParentNode | null = document): Element | null {
  if (!within) return null;
  for (const el of within.querySelectorAll(selector)) if (isShown(el)) return el;
  return null;
}

/** The control a <label> with these words points at. */
export function byLabel(text: string): HTMLElement | null {
  const label = byText('label', text, { prefix: true });
  if (!label) return null;
  const forId = label.getAttribute('for');
  return (forId ? document.getElementById(forId) : label.querySelector('input,select,textarea')) as HTMLElement | null;
}

/** Sets a form field as if typed, so the app's own form state sees it. */
export function setField(el: Element | null, value: string) {
  if (!el) return;
  const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const proto = Object.getPrototypeOf(input) as object;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Chooses the option of a <select> whose words are `text`. */
export function chooseOption(el: Element | null, text: string) {
  const select = el as HTMLSelectElement | null;
  const option = select && [...select.options].find((o) => norm(o.textContent) === text);
  if (option) setField(select, option.value);
}
