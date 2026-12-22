import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { formatTime } from '@shared/format';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useTenant } from '@/hooks/useTenant';
import { computeClassTotal } from '@/features/enrolment/lib/computeClassTotal';
import { formatClassAgeRange } from '@/features/classes/lib/formatClassAgeRange';
import { getOfferingCoverPublicUrl } from '@/features/classes/lib/offeringImageStorage';
import { formatOfferingPrice } from '@/lib/formatOfferingPrice';
import type { PublicOffering } from '@/schemas';

/**
 * ClassCard: Presentational component for individual class display
 * - Shows class info (time, capacity, price)
 * - Enrol button for parents/guests; view-students for admins
 * - No state management or hooks (except useTranslation and useNavigate for UI)
 *
 * WCAG: Proper button labels with class name
 */

interface ClassCardProps {
  class: PublicOffering;
  currency: string;
  /** Places left (audit C19); undefined when not known. */
  placesLeft?: number;
  /** The page shows the address once at the top, so the card leaves it out. */
  hideLocation?: boolean;
}

export function ClassCard({ class: cls, currency, placesLeft, hideLocation = false }: ClassCardProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, isLoading } = useCurrentUser();
  const tenant = useTenant();
  const isAdmin = user?.role.includes('tenant_admin') ?? false;
  const displayMinor =
    tenant != null
      ? computeClassTotal({ price_minor: cls.price_minor }, tenant).chargeMinor
      : cls.price_minor;

  const handlePrimaryAction = () => {
    if (isLoading) {
      return;
    }

    if (isAdmin) {
      navigate(`/admin/people?class=${cls.id}`);
      return;
    }

    const intent = {
      from: '/enrol' as const,
      classId: cls.id,
      seasonId: cls.season_id,
    };

    // The class goes in the address too, so a copied or shared link opens enrolment with it picked.
    const link = cls.season_id
      ? `/enrol?${new URLSearchParams({ class: cls.id, term: cls.season_id }).toString()}`
      : '/enrol';
    navigate(link, { state: intent });
  };

  const actionLabel = isAdmin ? t('pages.classes.view_students') : t('pages.classes.enrol');
  const ageLabel = formatClassAgeRange(t, cls.min_age, cls.max_age);
  const coverUrl = getOfferingCoverPublicUrl(cls.cover_image_path, cls.updated_at);

  return (
    <div className="border border-gray-300 rounded-lg overflow-hidden bg-white shadow-sm hover:shadow-md transition-shadow">
      {/* No photo, no box: an empty grey block looks broken. */}
      {coverUrl && <img src={coverUrl} alt="" className="w-full h-40 object-cover" loading="lazy" />}

      <div className="p-6">
        {/* h2 because ClassCard is a direct subsection of the main page h1 */}
        <h2 className="font-bold text-lg mb-2">{cls.name}</h2>

        <div className="space-y-2 mb-4 text-sm text-gray-600">
          <p>
            <span className="font-semibold">{t('pages.classes.time')}:</span>{' '}
            {/* The day first: the same class often runs on two days, and the cards looked the same. */}
            {cls.day_of_week != null && <>{t(`form.class.day_${cls.day_of_week}`)}, </>}
            {/* Isolated left-to-right so a Hebrew page shows 16:00 – 16:40, not 16:40 – 16:00. */}
            <bdi dir="ltr">
              {formatTime(cls.start_time, i18n.language)} – {formatTime(cls.end_time, i18n.language)}
            </bdi>
          </p>
          {cls.category_name && (
            <p>
              <span className="font-semibold">{t('pages.classes.level')}:</span>{' '}
              {cls.category_name}
            </p>
          )}
          {ageLabel && (
            <p>
              <span className="font-semibold">{t('pages.classes.ages')}:</span>{' '}
              <bdi dir="ltr">{ageLabel}</bdi>
            </p>
          )}
          {cls.location && !hideLocation && (
            <p>
              <span className="font-semibold">{t('pages.classes.location')}:</span>{' '}
              {cls.location}
            </p>
          )}

          {placesLeft !== undefined && (
            <p className={placesLeft > 0 ? 'font-medium text-gray-800' : 'font-medium text-amber-800'}>
              {placesLeft > 0 ? t('pages.classes.places_left', { count: placesLeft }) : t('pages.classes.full')}
            </p>
          )}

          <p className="text-lg font-semibold text-primary">
            {formatOfferingPrice(t, displayMinor, currency, i18n.language, cls)}
          </p>
        </div>

        <Button
          variant="primary"
          fullWidth
          onClick={handlePrimaryAction}
          disabled={isLoading}
          aria-label={`${actionLabel} - ${cls.name}`}
        >
          {actionLabel}
        </Button>
      </div>
    </div>
  );
}
