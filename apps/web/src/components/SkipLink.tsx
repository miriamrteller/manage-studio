import type { MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { placeFocus } from '@/lib/focusPlace';

export const MAIN_ID = 'main';

/** The first Tab stop on every page: past the header and the menu, straight to the page itself. */
export function SkipLink() {
  const { t } = useTranslation();
  const toMain = (event: MouseEvent) => {
    // Moves there without putting #main in the address, which the page's own links use.
    event.preventDefault();
    const main = document.getElementById(MAIN_ID);
    if (!main) return;
    main.scrollIntoView({ block: 'start' });
    placeFocus(main);
  };
  return (
    <a href={`#${MAIN_ID}`} onClick={toMain} className="skip-link">
      {t('accessibility.skip_to_content')}
    </a>
  );
}
