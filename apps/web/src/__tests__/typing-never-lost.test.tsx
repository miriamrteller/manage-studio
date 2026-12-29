// @vitest-environment jsdom
/**
 * Typing that disappeared (owner, 29 Dec 2026: "Do not ever want [a studio] to spend time putting
 * in info into the system and then it disappearing"). Every form in the app was read; these are
 * the shared pieces and the places that had a bug of their own.
 * Run: pnpm -C apps/web test typing-never-lost.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRef } from 'react';

const h = vi.hoisted(() => ({
  translate: vi.fn(),
  saveWords: vi.fn(async (..._a: unknown[]) => {}),
  saveQuote: vi.fn(async (_d: unknown) => 'q1'),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }) }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', name: 'Lumen', subdomain: 'lumen', currency: 'ILS' }) }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/email-texts/emailTextService', () => ({
  useEmailTexts: () => ({ data: {} }),
  saveEmailTexts: h.saveWords,
  translateWords: h.translate,
}));
vi.mock('@/features/quotes/hooks/useQuotes', async () => {
  const { useMutation } = await import('@tanstack/react-query');
  return { useQuotePackages: () => ({ data: [] }), useQuoteMutations: () => ({ save: useMutation({ mutationFn: h.saveQuote }) }) };
});

import { useEditableEmail } from '@/features/email-texts/useEditableEmail';
import { useEditedOver } from '@/hooks/useEditedOver';
import { useSetAsideForms } from '@/hooks/useSetAsideForms';
import { QuoteEditor, type UnsavedQuote } from '@/features/quotes/components/QuoteEditor';
import type { QuoteDraft } from '@/features/quotes/lib/quoteSchemas';

beforeEach(() => {
  h.translate.mockReset();
  h.saveWords.mockReset();
  h.saveWords.mockResolvedValue(undefined);
  h.saveQuote.mockReset();
  h.saveQuote.mockResolvedValue('q1');
});
afterEach(cleanup);

describe('email words', () => {
  it('a sign-off typed while the message is being translated stays', async () => {
    let answer: (v: string) => void = () => {};
    h.translate.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const { result } = renderHook(() => useEditableEmail('quote'));
    act(() => result.current.setOwn('message', 'Here is your quote'));
    let writing: Promise<void> = Promise.resolve();
    act(() => { writing = result.current.refreshOther('message'); });
    act(() => result.current.setOwn('signoff', 'See you soon'));
    await act(async () => { answer('הנה הצעת המחיר'); await writing; });
    expect(result.current.shown.message).toEqual({ en: 'Here is your quote', he: 'הנה הצעת המחיר' });
    expect(result.current.shown.signoff.en).toBe('See you soon');
  });

  it('a translation of words changed since is dropped, never the words', async () => {
    let answer: (v: string) => void = () => {};
    h.translate.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    const { result } = renderHook(() => useEditableEmail('quote'));
    act(() => result.current.setOwn('message', 'Old words'));
    let writing: Promise<void> = Promise.resolve();
    act(() => { writing = result.current.refreshOther('message'); });
    act(() => result.current.setOwn('message', 'New words'));
    await act(async () => { answer('מילים ישנות'); await writing; });
    expect(result.current.shown.message.en).toBe('New words');
    expect(result.current.shown.message.he).not.toBe('מילים ישנות');
  });
});

describe('fields over saved values', () => {
  it('saving something else leaves what is typed; a saved field follows again', () => {
    const { result, rerender } = renderHook(({ saved }) => useEditedOver(saved), { initialProps: { saved: { color: 'red', font: 'a' } } });
    act(() => result.current.edit({ color: 'blue' }));
    rerender({ saved: { color: 'red', font: 'b' } });
    expect(result.current.values).toEqual({ color: 'blue', font: 'b' });
    rerender({ saved: { color: 'blue', font: 'b' } });
    act(() => result.current.settle({ color: 'blue' }));
    rerender({ saved: { color: 'green', font: 'b' } });
    expect(result.current.values.color).toBe('green');
  });
  it('typed again while it was saving: the newer text stays', () => {
    const { result } = renderHook(() => useEditedOver({ color: 'red' }));
    act(() => result.current.edit({ color: 'blue' }));
    act(() => result.current.edit({ color: 'navy' }));
    act(() => result.current.settle({ color: 'blue' }));
    expect(result.current.values.color).toBe('navy');
  });
});

it('opening another row sets the unfinished form aside, and brings it back', () => {
  type F = { id?: string; name: string };
  const { result } = renderHook(() => useSetAsideForms<F>((f) => f.id));
  const fresh = (id?: string) => () => ({ id, name: 'saved' });
  const typed: F = { id: 'a', name: 'typed' };
  expect(result.current.open(typed, 'b', fresh('b'))).toEqual({ id: 'b', name: 'saved' });
  expect(result.current.open(null, 'a', fresh('a'))).toBe(typed);
  result.current.done(typed);
  expect(result.current.open(null, 'a', fresh('a')).name).toBe('saved');
});

describe('a quote', () => {
  const draft: QuoteDraft = {
    id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', lead_id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4c', engagement_id: null, title: 'Quote', shoot_date: null, valid_until: null,
    notes: null, deposit_percent: 0, balance_max_installments: 1, send_contract_on_accept: false,
    lines: [{ offering_id: null, description: 'Session', qty: 1, unit_price_minor: 50000, is_optional: false, is_selected: true }],
  } as QuoteDraft;
  const onSaved = vi.fn();
  const show = (unsaved = createRef<UnsavedQuote>()) => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <QuoteEditor initial={draft} currency="ILS" editable canEmail onSaved={onSaved} unsaved={unsaved} />
      </QueryClientProvider>,
    );
    return unsaved;
  };
  beforeEach(() => onSaved.mockReset());

  it('a price that isn\'t an amount stops the save and says so, instead of saving the old one', async () => {
    show();
    fireEvent.change(screen.getByLabelText('pages.quotes.lines.unit_price'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.quotes.save' }));
    expect(await screen.findByText('pages.quotes.errors.invalid')).toBeTruthy();
    expect(h.saveQuote).not.toHaveBeenCalled();
  });

  it('"Save quote" saves the email\'s words too, before leaving the page', async () => {
    h.translate.mockResolvedValue('שלום');
    show();
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    fireEvent.change(screen.getByLabelText('email_texts.label_message'), { target: { value: 'My words' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.quotes.save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith('q1', { email: false }));
    expect(h.saveWords.mock.calls[0][2]).toMatchObject({ message: { en: 'My words' } });
  });

  it('when the words can\'t be saved, nothing leaves the screen', async () => {
    h.saveWords.mockRejectedValue(new Error('offline'));
    h.translate.mockResolvedValue('שלום');
    show();
    fireEvent.click(screen.getByRole('button', { name: 'email_texts.edit' }));
    fireEvent.change(screen.getByLabelText('email_texts.label_message'), { target: { value: 'My words' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.quotes.save_and_email' }));
    expect(await screen.findByText('email_texts.save_error')).toBeTruthy();
    expect(h.saveQuote).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('My words')).toBeTruthy();
  });

  it('sending from the panel above saves what was changed first; nothing changed saves nothing', async () => {
    const unsaved = show();
    await act(async () => { await unsaved.current!.save(); });
    expect(h.saveQuote).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('pages.quotes.lines.unit_price'), { target: { value: '620' } });
    expect(unsaved.current!.ready()).toBe(true);
    await act(async () => { await unsaved.current!.save(); });
    expect(h.saveQuote.mock.calls[0][0]).toMatchObject({ lines: [{ unit_price_minor: 62000 }] });
  });
});

// Found by the tests above: "Private" in Your columns and the ready-made channels in Where clients
// come from never saved. The save read the box a moment later, when React had put it back.
it('no save reads a box after the press', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { join, resolve } = await import('node:path');
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === '__tests__' ? [] : walk(join(dir, e.name))) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : [],
    );
  const late = walk(resolve(__dirname, '..')).filter((f) =>
    /\b(mutate|mutateAsync|run|finish)\(\s*(async\s*)?\(\) =>[^;\n]*\b(e|ev|event)\.target\./.test(readFileSync(f, 'utf8')),
  );
  expect(late).toEqual([]);
});
