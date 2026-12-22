import { Menu } from '@base-ui/react/menu';
import { DirectionProvider } from '@base-ui/react/direction-provider';
import { useTranslation } from 'react-i18next';

export interface MoreMenuItem {
  label: string;
  onSelect: () => void;
}

/**
 * "More" button for a row's less-used actions, so the row keeps one or two main buttons.
 * Base UI Menu: arrow keys move between items, Escape closes and returns focus, and it
 * follows the reading direction (Hebrew is right to left).
 */
export function MoreMenu({ items, label }: { items: MoreMenuItem[]; label?: string }) {
  const { t } = useTranslation();
  const direction =
    typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
  return (
    <DirectionProvider direction={direction}>
      <Menu.Root>
        <Menu.Trigger
          aria-label={label}
          className="inline-flex items-center rounded-[var(--radius-button)] border border-[var(--border-hairline)] px-3 py-1 text-sm whitespace-nowrap text-[var(--color-text-primary)] hover:bg-[var(--tint-primary-05)] focus-visible:outline-2 outline-offset-2"
        >
          {t('common.more')}
          <span aria-hidden="true" className="ms-1">▾</span>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={8} className="z-[var(--z-tooltip)]">
            <Menu.Popup
              dir={direction}
              className="min-w-[10rem] rounded-md border bg-[var(--surface-base)] py-1 text-sm shadow-md outline-none"
            >
              {items.map((item) => (
                <Menu.Item
                  key={item.label}
                  onClick={item.onSelect}
                  className="block w-full cursor-pointer px-3 py-2 text-start outline-none data-[highlighted]:bg-[var(--tint-primary-05)]"
                >
                  {item.label}
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </DirectionProvider>
  );
}
