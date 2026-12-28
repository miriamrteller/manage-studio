// @vitest-environment jsdom
/**
 * Bug (owner, 28 Dec 2026): on the clients table the search box froze after the first letter.
 * The box was switched off (disabled) while the list was fetching, so the browser dropped the
 * cursor out of it and the rest of the name went nowhere. A search box must stay typeable,
 * and keep its cursor, while results load.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { PersonSearch } from '@/features/people/components/PersonSearch';
import { ListSearchInput } from '@/components/shared/table/ListSearchInput';

afterEach(cleanup);

function FetchingPersonSearch() {
  const [q, setQ] = useState('');
  // Fetching starts as soon as anything is typed, and never finishes in this test.
  return <PersonSearch value={q} onChange={setQ} isSearching={q.length > 0} />;
}

function FetchingListSearch() {
  const [q, setQ] = useState('');
  return <ListSearchInput value={q} onChange={setQ} isSearching={q.length > 0} debounceMs={0} />;
}

describe('search boxes stay typeable while results load', () => {
  for (const [name, Component] of [
    ['clients search (PersonSearch)', FetchingPersonSearch],
    ['table search (ListSearchInput)', FetchingListSearch],
  ] as const) {
    it(`${name}: a full name can be typed while fetching`, () => {
      render(<Component />);
      const input = screen.getByRole('textbox') as HTMLInputElement;
      input.focus();
      let typed = '';
      for (const letter of 'Test Person') {
        typed += letter;
        fireEvent.change(input, { target: { value: typed } });
        expect(input.disabled).toBe(false);
        expect(document.activeElement).toBe(input);
      }
      expect(input.value).toBe('Test Person');
    });
  }
});
