import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useVisibleNav } from '@/components/Navigation/useVisibleNav';
import { navHintKey } from '@/components/Navigation/navigationConfig';

/**
 * "Everything in Settings" (easy-to-find audit, 24 Dec 2026): every Settings tab with its one
 * line, folded, on the first tab. On a phone the tab row shows only a few tabs; this shows all.
 * Built from the same menu config as the tabs, so the two always match.
 */
export function SettingsContents() {
  const { t } = useTranslation();
  const { sections, navLabel, vertical } = useVisibleNav();
  const tabs = sections.flatMap((section) => section.items).filter((item) => item.area === 'settings');
  if (tabs.length < 2) return null;
  return (
    <details className="mb-6 rounded border border-border bg-white p-3">
      <summary className="cursor-pointer text-sm font-medium">
        {t('settings.contents.title', { count: tabs.length })}
      </summary>
      <ul className="mt-2 space-y-1 text-sm">
        {tabs.map((item) => {
          const hint = navHintKey(item, vertical);
          return (
            <li key={item.path}>
              <Link to={item.path} className="font-medium underline">
                {navLabel(item)}
              </Link>
              {hint && <span className="text-muted-foreground">: {t(hint)}</span>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
