import { useLayoutEffect, useRef, type ReactNode } from 'react';
import '@/styles/stack-on-phone.css';

/**
 * How a column shows on a phone, set on its heading as data-phone:
 *  - title: the row's name, on top (the first heading with words, when none is marked)
 *  - start / end: a tick box before the name, an arrow after it
 *  - actions: the row's buttons, with no label
 *  - hide: left out; opening the row shows it
 * Every other column is a line with its heading as the label.
 */
type PhoneRole = 'title' | 'start' | 'end' | 'actions' | 'hide';

/** The heading's visible words ("Name ↑" → "Name"; words only for screen readers don't count). */
function headingText(th: HTMLElement): string {
  const copy = th.cloneNode(true) as HTMLElement;
  for (const extra of copy.querySelectorAll('.sr-only, [aria-hidden="true"]')) extra.remove();
  return copy.textContent?.trim() ?? '';
}

function set(cell: HTMLElement, name: 'label' | 'phone' | 'empty', value: string | undefined) {
  if (value === undefined) delete cell.dataset[name];
  else if (cell.dataset[name] !== value) cell.dataset[name] = value;
}

/** Copies each column's heading and phone role onto its cells. */
export function labelCells(table: HTMLTableElement): void {
  const heads = [...(table.tHead?.rows[0]?.cells ?? [])].map((th) => ({
    text: headingText(th),
    role: th.dataset.phone as PhoneRole | undefined,
  }));
  const title = heads.find((h) => h.role === 'title') ?? heads.find((h) => h.text && !h.role);
  for (const body of table.tBodies) {
    for (const row of body.rows) {
      const cells = [...row.cells];
      if (cells.length !== heads.length) continue; // an opened row's one wide cell
      cells.forEach((cell, i) => {
        const head = heads[i];
        const role = head === title ? 'title' : head.role;
        const empty = /^[—–-]?$/.test(cell.textContent?.trim() ?? '') && !cell.querySelector('button, a, input, select, textarea, img, svg');
        set(cell, 'phone', role);
        set(cell, 'label', role || !head.text ? undefined : head.text);
        set(cell, 'empty', empty && role !== 'title' ? '' : undefined);
      });
    }
  }
}

/**
 * The box around a list's table. On a phone every row becomes a card (styles/stack-on-phone.css),
 * labelled from the table's own headings, so a list can't squash or run off the side. Use it for
 * every table of rows; lists-fit-a-phone.test.ts checks.
 */
export function PhoneList({ className = 'card overflow-x-auto', children }: { className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const label = () => {
      for (const table of el.querySelectorAll('table')) if (table.closest('.stack-on-phone') === el) labelCells(table);
    };
    label();
    // Rows and words change without this box rendering again (an opened row, another language).
    const watch = new MutationObserver(label);
    watch.observe(el, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, []);

  return (
    <div ref={box} className={`stack-on-phone ${className}`}>
      {children}
    </div>
  );
}
