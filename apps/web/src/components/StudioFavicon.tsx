import { useEffect } from 'react';
import { useTenant } from '@/hooks/useTenant';
import { applyFavicon, studioFaviconUrl } from '@/lib/studioFavicon';

/**
 * The browser tab on a studio host shows the studio's logo; elsewhere (app.opalswift.com, no
 * logo) OpalSwift's icon. The tab's words are PageName's.
 */
export function StudioFavicon() {
  const url = studioFaviconUrl(useTenant());
  useEffect(() => {
    applyFavicon(url);
  }, [url]);
  return null;
}
