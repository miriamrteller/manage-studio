import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { isPlatformOwnerOnly } from '@/components/PlatformOwnerNotice';
import { useTranslation } from 'react-i18next';
import { useAuthSession } from '@/hooks/useAuth';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useTenantQuery } from '@/hooks/useTenant';
import { useWorkModes } from '@/hooks/useWorkModes';
import {
  clearEnrollmentIntent,
  readEnrollmentIntent,
  type EnrollmentIntent,
} from '@/lib/enrollment-intent';
import { hasParentRole } from '@/lib/parentRoles';
import { hasTeacherRole } from '@/lib/teacherRoles';
import { isPlatformAppHost } from '@/lib/resolveTenantSubdomain';
import { CLIENT_PORTAL_PATH } from '@shared/appPaths';

/**
 * DashboardRedirectPage: Smart redirect based on user role
 * 
 * After login, this page checks the user's role and redirects to the most
 * appropriate authenticated page:
 * - If enrolling in a class → return to /enrol (not for photographer tenants:
 *   their clients have no class enrolment / child setup, so the intent is
 *   dropped and they continue to their portal below)
 * - tenant_admin → /admin
 * - teacher (staff) → /teach
 * - parent/guardian/account_holder → /dashboard/portal
 * - student/adult_student → /dashboard/student
 * - No matching role → /classes (fallback)
 * 
 * their role-appropriate menu items in the nav drawer.
 */

export default function DashboardRedirectPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { session, isLoading: sessionLoading } = useAuthSession();
  const { user, isLoading: profileLoading } = useCurrentUser();
  const { isLoading: tenantLoading } = useTenantQuery();
  const { classes } = useWorkModes();
  const isLoading = sessionLoading || profileLoading;

  useEffect(() => {
    if (isLoading) {
      return;
    }

    // Authenticated in Supabase Auth but no user_profiles row (403 / missing profile)
    if (session && !user) {
      return;
    }

    if (!session) {
      navigate('/login', { replace: true, state: location.state });
      return;
    }

    if (!user) {
      return;
    }

    // The platform host (app.<root>) has no studio pages: its home is the
    // OpalSwift welcome page, which lists studios and "Set up a new studio".
    if (isPlatformAppHost()) {
      navigate('/', { replace: true });
      return;
    }

    const intent = readEnrollmentIntent(location.state as EnrollmentIntent | null);
    if (intent?.classId) {
      // Classes (Settings › Business) decides where the intent goes; wait for the tenant.
      if (tenantLoading) return;
      clearEnrollmentIntent();
      if (classes) {
        navigate('/enrol', { replace: true, state: { ...intent, viaDashboardRedirect: true } });
        return;
      }
    }

    const from =
      location.state &&
      typeof location.state === 'object' &&
      typeof (location.state as { from?: unknown }).from === 'string'
        ? (location.state as { from: string }).from
        : null;
    if (from?.startsWith('/') && !from.startsWith('//')) {
      navigate(from, { replace: true });
      return;
    }

    // Determine redirect based on user role
    // Users can have multiple roles, so check in priority order
    if (isPlatformOwnerOnly(user)) {
      // The platform owner on a studio address: the studio's admin, which
      // first asks them to confirm (support access), never /classes.
      navigate('/admin', { replace: true });
    } else if (user.role.includes('tenant_admin')) {
      navigate('/admin', { replace: true });
    } else if (hasTeacherRole(user.role)) {
      navigate('/teach', { replace: true });
    } else if (hasParentRole(user.role)) {
      navigate(CLIENT_PORTAL_PATH, { replace: true });
    } else if (user.role.some((r: string) => ['student', 'adult_student'].includes(r))) {
      navigate('/dashboard/student', { replace: true });
    } else {
      // No recognized role - fallback to classes
      navigate('/classes', { replace: true });
    }
  }, [session, user, isLoading, navigate, location.state, tenantLoading, classes]);

  if (!isLoading && session && !user) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center px-4">
        <div
          role="alert"
          className="max-w-md rounded-lg border border-red-200 bg-red-50 p-6 text-center"
        >
          <h1 className="mb-2 text-xl font-semibold text-red-700">
            {t('errors.session_setup_failed')}
          </h1>
          <p className="text-red-600">{t('errors.user_not_found')}</p>
        </div>
      </div>
    );
  }

  // Show nothing while redirecting
  return null;
}
