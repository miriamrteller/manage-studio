import React, { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

interface ListSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  isSearching?: boolean;
  placeholder?: string;
  id?: string;
  debounceMs?: number;
}

/**
 * The one search box for every list (owner, 29 Dec 2026: "every filter needs to search by name").
 * It sits at the top of the list, above or beside its filters, and searches the whole list
 * together with whichever filter is on. Typing stays smooth: the list is asked again only once
 * typing pauses, and the box is never switched off while results load (28 Dec 2026 freeze).
 * Match rows with `matchesSearch` (packages/shared/src/nameSearch.ts) or a server search, and
 * say when nothing matches with `NoSearchMatches`.
 */
export function ListSearchInput({
  value,
  onChange,
  isSearching = false,
  placeholder,
  id = 'list-search',
  debounceMs = 300,
}: ListSearchInputProps) {
  const { t } = useTranslation();
  const [localValue, setLocalValue] = useState(value);
  const [seen, setSeen] = useState(value);
  const label = placeholder ?? t('common.search_by_name');

  // The latest onChange, so a new function on every render doesn't send the same words again.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  const sent = useRef(value);

  // Cleared from outside (a "Clear" button under the list): the box empties too.
  if (value !== seen) {
    setSeen(value);
    if (value === '') setLocalValue('');
  }

  useEffect(() => {
    sent.current = value;
  }, [value]);

  useEffect(() => {
    if (localValue === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = localValue;
      onChangeRef.current(localValue);
    }, debounceMs);
    return () => clearTimeout(timer);
  }, [localValue, debounceMs]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalValue(e.target.value);
  };

  const handleClear = () => {
    setLocalValue('');
    sent.current = '';
    onChangeRef.current('');
  };

  return (
    <div className="flex w-full max-w-sm items-center gap-2" data-testid="list-search">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative flex-1">
        <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
        <input
          id={id}
          type="text"
          dir="auto"
          autoComplete="off"
          placeholder={label}
          value={localValue}
          onChange={handleChange}
          aria-busy={isSearching}
          className="form-input w-full"
          style={{ paddingInlineStart: '2.25rem' }}
          aria-label={label}
        />
      </div>
      {localValue && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleClear}
          aria-label={t('common.clear')}
          className="text-gray-500"
          title={t('common.clear')}
        >
          ✕
        </Button>
      )}
    </div>
  );
}

/**
 * Said plainly when a search finds nothing (with whichever filter is on), with one press to
 * clear it. Shows nothing while nothing is typed or something matches.
 */
export function NoSearchMatches({ query, found, onClear }: { query: string; found: number; onClear: () => void }) {
  const { t } = useTranslation();
  if (!query.trim() || found > 0) return null;
  return (
    <p className="text-sm text-gray-600" role="status" data-testid="search-no-matches">
      <span dir="auto">{t('common.search_none', { query: query.trim() })}</span>{' '}
      <button type="button" className="text-primary underline" onClick={onClear}>
        {t('common.clear_search')}
      </button>
    </p>
  );
}
