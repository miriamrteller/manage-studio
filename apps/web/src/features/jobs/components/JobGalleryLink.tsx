import { useTranslation } from 'react-i18next';
import { safeGalleryUrl } from '../lib/galleryUrl';

/** Small "Gallery" link for a Shoots list row; nothing when there is no valid link. */
export function JobGalleryRowLink({ url, clientName }: { url: string | null; clientName: string | null }) {
  const { t } = useTranslation();
  const href = safeGalleryUrl(url);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-xs font-medium underline"
      aria-label={t('pages.jobs.open_gallery_for', { name: clientName ?? '—' })}
    >
      {t('pages.jobs.gallery')}
    </a>
  );
}
