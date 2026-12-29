// @vitest-environment jsdom
/**
 * The one shared list search box (owner, 29 Dec 2026: "every filter needs to search by name"):
 * it waits for typing to pause, sends each search once (not again on every new render, which
 * sent a list back to page 1), empties when the list clears it, and says when nothing matches.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { ListSearchInput, NoSearchMatches } from '@/components/shared/table';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o?.query ? `${key}:${o.query}` : key) }),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ListSearchInput', () => {
  it('sends the words once typing pauses, and only once', () => {
    vi.useFakeTimers();
    const sent: string[] = [];
    function Page() {
      const [, setRenders] = useState(0);
      return (
        <>
          {/* A new function on every render, as lists pass it. */}
          <ListSearchInput value="" onChange={(q) => sent.push(q)} />
          <button type="button" onClick={() => setRenders((n) => n + 1)}>again</button>
        </>
      );
    }
    render(<Page />);
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'sa' } });
    fireEvent.change(box, { target: { value: 'sara' } });
    expect(sent).toEqual([]);
    act(() => vi.advanceTimersByTime(300));
    expect(sent).toEqual(['sara']);
    fireEvent.click(screen.getByText('again'));
    act(() => vi.advanceTimersByTime(1000));
    expect(sent).toEqual(['sara']);
  });

  it('empties when the list clears the search', () => {
    function Page() {
      const [q, setQ] = useState('');
      return (
        <>
          <ListSearchInput value={q} onChange={setQ} debounceMs={0} />
          <NoSearchMatches query={q} found={0} onClear={() => setQ('')} />
        </>
      );
    }
    vi.useFakeTimers();
    render(<Page />);
    const box = screen.getByRole('textbox') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'zed' } });
    act(() => vi.advanceTimersByTime(0));
    expect(screen.getByTestId('search-no-matches').textContent).toContain('common.search_none:zed');
    fireEvent.click(screen.getByText('common.clear_search'));
    expect(box.value).toBe('');
    expect(screen.queryByTestId('search-no-matches')).toBeNull();
  });

  it('says nothing while something matches or nothing is typed', () => {
    render(<NoSearchMatches query="sara" found={2} onClear={() => undefined} />);
    expect(screen.queryByTestId('search-no-matches')).toBeNull();
    cleanup();
    render(<NoSearchMatches query="  " found={0} onClear={() => undefined} />);
    expect(screen.queryByTestId('search-no-matches')).toBeNull();
  });
});
