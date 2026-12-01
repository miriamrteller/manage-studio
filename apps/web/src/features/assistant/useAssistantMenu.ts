import { useMemo } from 'react';
import { groupNavEntries } from '@/components/Navigation/navigationConfig';
import { useVisibleNav } from '@/components/Navigation/useVisibleNav';

/** One page of the admin's menu, by the name they see ("Classes › Seasons"). */
export interface AssistantMenuPage {
  path: string;
  label: string;
}

/**
 * The studio admin pages this person's menu shows, with the studio's own words, so
 * Ask OpalSwift looks only at pages they have and names them as the menu does.
 * Only page names and addresses: no studio data.
 */
export function useAssistantMenu(): AssistantMenuPage[] {
  const { sections, navLabel, entryLabel } = useVisibleNav();
  return useMemo(
    () =>
      sections
        .filter((section) => section.sectionKey === 'main')
        .flatMap((section) => groupNavEntries(section.items))
        .flatMap((entry) =>
          entry.items.map((item) => ({
            path: item.path,
            label: (entry.items.length > 1 ? `${entryLabel(entry)} › ${navLabel(item)}` : navLabel(item)).slice(0, 80),
          })),
        )
        .slice(0, 80),
    [sections, navLabel, entryLabel],
  );
}
