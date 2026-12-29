// @vitest-environment jsdom
/**
 * A field that saves itself (owner, 29 Dec 2026). Bug: emails typed on imported payments lived only
 * on the screen, so leaving the page lost them all. What is typed is never lost, whatever happens.
 * Run: pnpm -C apps/web test saved-field.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { field?: string }) => (o?.field ? `${k}:${o.field}` : k), i18n: { language: 'en' } }),
}));

import { SavedEmailField, isWholeEmail } from '@/components/shared/SavedEmailField';
import { SAVE_AFTER_MS, type SaveAnswer } from '@/hooks/useSavedField';

const onSave = vi.fn(async (_v: string): Promise<SaveAnswer> => ({ ok: true }));
function show(saved = '') {
  return render(<SavedEmailField label="Email" saved={saved} draftKey="t:1" onSave={onSave} incompleteNote="half" emptyNote="needed" />);
}
const field = () => screen.getByLabelText('Email') as HTMLInputElement;
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  onSave.mockReset();
  onSave.mockImplementation(async () => ({ ok: true }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('saves by itself', () => {
  it('a moment after typing stops, once, with a Saved mark', async () => {
    show();
    type('dana@example.com');
    expect(screen.queryByText('common.saved_mark')).toBeNull();
    await wait(SAVE_AFTER_MS - 100);
    expect(onSave).not.toHaveBeenCalled();
    await wait(200);
    expect(onSave.mock.calls).toEqual([['dana@example.com']]);
    expect(screen.getByText('common.saved_mark')).toBeTruthy();
    await wait(5000);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('at once on leaving the field, on Enter and on the tick', async () => {
    const view = show();
    type('a@example.com');
    fireEvent.blur(field());
    await wait(0);
    type('b@example.com');
    fireEvent.keyDown(field(), { key: 'Enter' });
    await wait(0);
    type('c@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'common.save_field:Email' }));
    await wait(0);
    expect(onSave.mock.calls.map((c) => c[0])).toEqual(['a@example.com', 'b@example.com', 'c@example.com']);
    view.unmount();
  });

  it('on leaving the page in the middle', async () => {
    const view = show();
    type('dana@example.com');
    view.unmount();
    await wait(0);
    expect(onSave).toHaveBeenCalledWith('dana@example.com');
  });

  it('what is typed while it is saving is kept and saved next', async () => {
    let finish: (a: SaveAnswer) => void = () => {};
    onSave.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    show();
    type('dana@example.co');
    fireEvent.blur(field());
    await wait(0);
    type('dana@example.com');
    await act(async () => finish({ ok: true }));
    expect(field().value).toBe('dana@example.com');
    await wait(SAVE_AFTER_MS + 100);
    expect(onSave.mock.calls.map((c) => c[0])).toEqual(['dana@example.co', 'dana@example.com']);
  });
});

describe('saves once', () => {
  it('a field that goes away while it is saving doesn\'t save the same value again', async () => {
    let finish: (a: SaveAnswer) => void = () => {};
    onSave.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const view = show();
    type('dana@example.com');
    fireEvent.blur(field());
    await wait(0);
    view.unmount();
    await act(async () => finish({ ok: true }));
    await wait(0);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('what can\'t be saved yet is never lost', () => {
  it('half an email stays, says so, and is there after leaving and coming back', async () => {
    const first = show();
    type('ruth@exa');
    fireEvent.blur(field());
    await wait(SAVE_AFTER_MS + 100);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('half')).toBeTruthy();
    first.unmount();
    show();
    expect(field().value).toBe('ruth@exa');
  });

  it('an email another client has stays with the reason, and isn\'t tried again by itself', async () => {
    onSave.mockImplementation(async () => ({ ok: false, reason: 'Noa has it' }));
    const first = show();
    type('noa@example.com');
    fireEvent.blur(field());
    await wait(0);
    expect(screen.getByRole('alert').textContent).toBe('Noa has it');
    expect(field().value).toBe('noa@example.com');
    await wait(10_000);
    expect(onSave).toHaveBeenCalledTimes(1);
    first.unmount();
    show();
    expect(field().value).toBe('noa@example.com');
  });

  it('with no connection it stays, and the tick tries again', async () => {
    onSave.mockRejectedValueOnce(new Error('offline'));
    show();
    type('dana@example.com');
    fireEvent.blur(field());
    await wait(0);
    expect(screen.getByRole('alert').textContent).toBe('common.save_later');
    expect(field().value).toBe('dana@example.com');
    fireEvent.click(screen.getByRole('button', { name: 'common.save_field:Email' }));
    await wait(0);
    expect(screen.getByText('common.saved_mark')).toBeTruthy();
  });

  it('typed before the page closed: saved on the next visit', async () => {
    window.localStorage.setItem('draft:t:1', JSON.stringify({ over: '', text: 'dana@example.com' }));
    show();
    expect(field().value).toBe('dana@example.com');
    await wait(SAVE_AFTER_MS + 100);
    expect(onSave).toHaveBeenCalledWith('dana@example.com');
    expect(window.localStorage.getItem('draft:t:1')).toBeNull();
  });

  it('an old draft never overwrites an email saved since', async () => {
    window.localStorage.setItem('draft:t:1', JSON.stringify({ over: 'old@example.com', text: 'mine@example.com' }));
    show('newer@example.com');
    expect(field().value).toBe('newer@example.com');
    await wait(SAVE_AFTER_MS + 100);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('what it shows', () => {
  it('a saved email has the mark; an empty one says why it is needed; an email changed elsewhere follows', () => {
    const view = show('dana@example.com');
    expect(screen.getByText('common.saved_mark')).toBeTruthy();
    view.rerender(<SavedEmailField label="Email" saved="dana2@example.com" draftKey="t:1" onSave={onSave} />);
    expect(field().value).toBe('dana2@example.com');
    cleanup();
    show('');
    expect(screen.getByText('needed')).toBeTruthy();
    expect(screen.queryByText('common.saved_mark')).toBeNull();
  });
  it('knows a whole email', () => {
    expect(isWholeEmail('a@b.co')).toBe(true);
    for (const half of ['a', 'a@', 'a@b', 'a@b.', 'a@b.c', 'a b@c.co']) expect(isWholeEmail(half)).toBe(false);
  });
});
