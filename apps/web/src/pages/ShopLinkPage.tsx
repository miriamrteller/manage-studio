import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { PhotoShopLinkService, shopGalleryPath } from '@/features/jobs/services/photoShopLinkService';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';

type State = 'opening' | 'stopped' | 'sending' | 'sent' | 'failed';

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
      setState('failed');
      return;
    }
    PhotoShopLinkService.open(token)
      .then(({ engagementId }) => navigate(shopGalleryPath(engagementId), { replace: true }))
      .catch(() => setState('stopped'));
  }, [token, navigate]);

  const sendNew = () => {
    if (!token) return;
    setState('sending');
    PhotoShopLinkService.resend(token)
      .then(() => setState('sent'))
      .catch(() => setState('failed'));
  };

  return (
    <div className="mx-auto max-w-md space-y-3 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('pages.client_portal.photo_shop.title')}</h1>
      {state === 'opening' && (
        <p className="text-sm text-muted-foreground" role="status">{t('pages.client_portal.photo_shop.link_opening')}</p>
      )}
      {(state === 'stopped' || state === 'sending') && (
        <>
          <p className="text-sm" role="alert">{t('pages.client_portal.photo_shop.link_stopped')}</p>
          <Button onClick={sendNew} disabled={state === 'sending'}>
            {state === 'sending'
              ? t('pages.client_portal.photo_shop.link_sending')
              : t('pages.client_portal.photo_shop.link_send_new')}
          </Button>
        </>
      )}
      {state === 'sent' && (
        <p className="text-sm" role="status">{t('pages.client_portal.photo_shop.link_sent')}</p>
      )}
      {state === 'failed' && (
        <>
          <p className="text-sm text-error" role="alert">{t('pages.client_portal.photo_shop.link_expired')}</p>
          <Link className="text-sm font-medium underline" to="/login" state={{ from: CLIENT_PORTAL_PATH }}>
            {t('pages.client_portal.photo_shop.link_sign_in')}
          </Link>
        </>
      )}
    </div>
  );
}
