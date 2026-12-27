import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LinkStoppedBox } from '@/components/shared/LinkStoppedBox';
import { PhotoShopLinkService, shopGalleryPath } from '@/features/jobs/services/photoShopLinkService';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';

type State = 'opening' | 'stopped';

/**
 * /shop/:token — the link the studio sends with "Send shop link" and the gallery email.
 * Signs the client in (valid 3 days) and opens that shoot's gallery in the photo shop on
 * their page (owner, 22 Nov 2026: straight to the gallery, never another tab). Whoever was
 * signed in before in this browser (another client, a studio admin) is replaced by the
 * link's client. The token never stays in the address.
 *
 * From day 4 the link stops; one tap emails a fresh link to the client's own address
 * (owner, 24 Dec 2026: the link must always open for that email). It goes to the address
 * on the studio's record, so a forwarded email never lets someone else in.
 */
export default function ShopLinkPage() {
  const { t } = useTranslation();
  const { token } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<State>('opening');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Drop the token from the address at once. Not "/shop": that is the studio's public
    // shop now, where a refresh would leave the client.
    window.history.replaceState(window.history.state, '', shopGalleryPath(null));
    if (!token) {
      setState('stopped');
      return;
    }
    PhotoShopLinkService.open(token)
      .then(({ engagementId }) => navigate(shopGalleryPath(engagementId), { replace: true }))
      .catch(() => setState('stopped'));
  }, [token, navigate]);

  // The old link, even expired, asks for a new one; it goes to the client's own address.
  const sendNew = token ? () => PhotoShopLinkService.resend(token) : undefined;

  if (state === 'stopped') {
    return (
      <div className="p-8">
        <LinkStoppedBox onSendNew={sendNew} sentText={t('pages.client_portal.photo_shop.link_sent')}>
          <Link className="block text-sm font-medium underline" to="/login" state={{ from: CLIENT_PORTAL_PATH }}>
            {t('pages.client_portal.photo_shop.link_sign_in')}
          </Link>
        </LinkStoppedBox>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-3 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('pages.client_portal.photo_shop.title')}</h1>
      <p className="text-sm text-muted-foreground" role="status">{t('pages.client_portal.photo_shop.link_opening')}</p>
    </div>
  );
}
