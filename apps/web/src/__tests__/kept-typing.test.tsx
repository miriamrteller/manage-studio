// @vitest-environment jsdom
/**
 * What is typed in a form is kept until it is saved (owner, 29 Dec 2026: "Do not ever want [a
 * studio] to spend time putting in info into the system and then it disappearing").
 * Run: pnpm -C apps/web test kept-typing.test.tsx
 */
import { useEffect, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { KEEP_DAYS, keptTypingBelongsTo, typedOver, useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { localStore, sessionStore } from '@/lib/browserStorage';

interface Values {
  name: string;
  note: string;
}

function Form({
  id = 'one',
  saved = { name: '', note: '' },
  thisVisitOnly,
  fills,
}: {
  id?: string;
  saved?: Values;
  thisVisitOnly?: boolean;
  /** What the page itself puts in after a while. */
  fills?: string;
}) {
  const [v, setV] = useState(saved);
  const kept = useKeptTyping({ key: `test:${id}`, values: v, restore: setV, thisVisitOnly });
  useEffect(() => {
    if (!fills) return;
    const timer = setTimeout(() => setV((x) => ({ ...x, note: fills })), 5000);
    return () => clearTimeout(timer);
  }, [fills]);
  return (
    <form>
      <KeptTyping kept={kept} />
      <input aria-label="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
      <input aria-label="note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} />
      <button type="button" onClick={() => kept.done()}>
        save
      </button>
    </form>
  );
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const notice = () => screen.queryByRole('status');
const drafts = (store = localStore) => store.keys().filter((k) => k.startsWith('draft:form:'));

afterEach(() => vi.useRealTimers());

describe('typing kept until it is saved', () => {
  it('is there again after the form was closed, and says it is not saved yet', () => {
    render(<Form />);
    expect(notice()).toBeNull();
    type('name', 'Dana');
    expect(notice()).toBeNull();
    cleanup();
    render(<Form />);
    expect(value('name')).toBe('Dana');
    expect(notice()).toHaveTextContent('Not saved yet. We kept what you typed last time.');
  });

  it('is kept when the device freezes for a moment after a key press', () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const freeze = () => clock.mockReturnValue(now + 3000);
    // After the press is heard, and before the form shows the letter.
    document.addEventListener('change', freeze, true);
    try {
      render(<Form saved={{ name: 'Noa', note: '' }} />);
      type('name', 'Dana');
      cleanup();
      render(<Form saved={{ name: 'Noa', note: '' }} />);
      expect(value('name')).toBe('Dana');
      expect(notice()).toHaveTextContent('Not saved yet.');
    } finally {
      document.removeEventListener('change', freeze, true);
      clock.mockRestore();
    }
  });

  it('"Start again" goes back to what the form starts with, for good', () => {
    render(<Form saved={{ name: 'Noa', note: '' }} />);
    type('name', 'Dana');
    cleanup();
    render(<Form saved={{ name: 'Noa', note: '' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(value('name')).toBe('Noa');
    expect(notice()).toBeNull();
    cleanup();
    render(<Form saved={{ name: 'Noa', note: '' }} />);
    expect(value('name')).toBe('Noa');
    expect(drafts()).toEqual([]);
  });

  it('nothing is kept once it is saved, or typed back to what it was', () => {
    render(<Form />);
    type('name', 'Dana');
    expect(drafts()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(drafts()).toEqual([]);
    cleanup();
    render(<Form />);
    expect(value('name')).toBe('');
    type('name', 'Tal');
    type('name', '');
    expect(drafts()).toEqual([]);
  });

  it('one client never shows what was typed for another', () => {
    render(<Form id="dana" />);
    type('note', 'Prefers mornings');
    cleanup();
    render(<Form id="noa" />);
    expect(value('note')).toBe('');
    expect(notice()).toBeNull();
  });

  it('a value saved since then is shown, and the other fields keep what was typed', () => {
    render(<Form saved={{ name: 'Noa', note: '' }} />);
    type('note', 'Call after four');
    type('name', 'Noa A');
    cleanup();
    render(<Form saved={{ name: 'Noa Alder', note: '' }} />);
    expect(value('name')).toBe('Noa Alder');
    expect(value('note')).toBe('Call after four');
  });

  it('what the page fills in by itself is not typing', () => {
    vi.useFakeTimers();
    render(<Form fills="Filled in" />);
    // A press somewhere on the page, five seconds before.
    fireEvent.click(document.body);
    act(() => void vi.advanceTimersByTime(6000));
    expect(value('note')).toBe('Filled in');
    expect(drafts()).toEqual([]);
  });

  it(`is cleared away after ${KEEP_DAYS} days`, () => {
    render(<Form />);
    type('name', 'Dana');
    cleanup();
    vi.useFakeTimers({ now: Date.now() + (KEEP_DAYS + 1) * 86_400_000 });
    render(<Form />);
    expect(value('name')).toBe('');
    expect(drafts()).toEqual([]);
  });

  it('a page without a sign-in keeps it for this tab only', () => {
    render(<Form thisVisitOnly />);
    type('name', 'Dana');
    expect(drafts()).toEqual([]);
    expect(drafts(sessionStore)).toHaveLength(1);
  });

  it('is cleared when someone else signs in on the device, not when the same person does', () => {
    keptTypingBelongsTo('user-1');
    render(<Form />);
    type('name', 'Dana');
    keptTypingBelongsTo('user-1');
    expect(drafts()).toHaveLength(1);
    keptTypingBelongsTo('user-2');
    expect(drafts()).toEqual([]);
  });

  it('something else stored under the name breaks nothing', () => {
    render(<Form />);
    type('name', 'Dana');
    const [key] = drafts();
    cleanup();
    for (const bad of ['{', 'null', '{"over":"{","values":{},"at":' + Date.now() + '}']) {
      localStore.setItem(key, bad);
      render(<Form />);
      expect(value('name')).toBe('');
      cleanup();
    }
  });
});

describe('a form that closes and opens on the same page', () => {
  function Dialog({ reset }: { reset: boolean }) {
    const [open, setOpen] = useState(true);
    const [name, setName] = useState('');
    const kept = useKeptTyping({ key: open ? 'test:dialog' : null, values: { name }, restore: (v) => setName(v.name) });
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setOpen(!open);
            if (reset) setName('');
          }}
        >
          toggle
        </button>
        {open && (
          <>
            <KeptTyping kept={kept} />
            <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)} />
          </>
        )}
      </div>
    );
  }

  it.each([true, false])('has the text when opened again (emptied on close: %s)', (reset) => {
    render(<Dialog reset={reset} />);
    type('name', 'Dana');
    const toggle = screen.getByRole('button', { name: 'toggle' });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(value('name')).toBe('Dana');
    expect(notice()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(value('name')).toBe('');
    expect(drafts()).toEqual([]);
  });
});

it('a visitor who types, then signs in, keeps the text; the next person in the tab does not see it', () => {
  keptTypingBelongsTo('someone-before');
  sessionStore.removeItem('draft:owner');
  render(<Form thisVisitOnly />);
  type('name', 'Dana');
  keptTypingBelongsTo('user-1');
  expect(drafts(sessionStore)).toHaveLength(1);
  keptTypingBelongsTo('user-2');
  expect(drafts(sessionStore)).toEqual([]);
});

describe('typedOver', () => {
  it('a list that has not changed since comes back whole, and one that has does not', () => {
    expect(typedOver(['a'], ['a'], ['a', 'b'])).toEqual(['a', 'b']);
    expect(typedOver(['a', 'c'], ['a'], ['a', 'b'])).toBeNull();
    expect(typedOver({ a: 1 }, { a: 1 }, { a: 1 })).toBeNull();
  });
});
