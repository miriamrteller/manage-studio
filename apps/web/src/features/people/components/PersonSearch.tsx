import { useTranslation } from 'react-i18next';
import { ListSearchInput } from '@/components/shared/table/ListSearchInput';

interface PersonSearchProps {
  value: string;
  onChange: (value: string) => void;
  isSearching?: boolean;
}

/**
 * The clients search: the one shared list search box, with the clients wording. The clients
 * list waits for typing to pause itself, so every letter is passed on straight away here.
 */
export function PersonSearch({ value, onChange, isSearching = false }: PersonSearchProps) {
  const { t } = useTranslation();
  return (
    <ListSearchInput
      id="person-search"
      value={value}
      onChange={onChange}
      isSearching={isSearching}
      placeholder={t('pages.people.search_placeholder')}
      debounceMs={0}
    />
  );
}
