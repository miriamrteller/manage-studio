import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useTenant } from '@/hooks/useTenant';
import { isMemberOfTenant } from '@/lib/tenantMembership';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/**
 * "Edit this form" on the studio's own enquiry form (owner, 24 Dec 2026): only for a signed-in
 * admin of this studio, never for visitors. Opens Edit form; Back and Save come back here.
 */
export function EditThisFormLink() {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const tenant = useTenant();
  const location = useLocation();
  const released = useIsReleased()('edit_lead_form');
  const isAdmin = !!user && !!tenant?.id && user.role.includes('tenant_admin') && isMemberOfTenant(user, tenant.id);
  if (!released || !isAdmin) return null;
  const from = `${location.pathname}${location.search}`;
  return (
    <p className="text-end">
      <Link to={`/admin/leads/form?from=${encodeURIComponent(from)}`} className="text-sm underline">
        {t('pages.crm.inquire.edit_this_form')}
      </Link>
    </p>
  );
}
