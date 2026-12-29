import { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useTenantQuery } from '../hooks/useTenant';
import { isMemberOfTenant } from '@/lib/tenantMembership';
import { usePlatformViewLog } from '@/hooks/usePlatformViewLog';
import { hasParentRole } from '@/lib/parentRoles';
import { hasTeacherRole } from '@/lib/teacherRoles';
import { PlatformTermsGate } from '@/components/legal/PlatformTermsGate';
import { TrialEndedGate } from '@/components/billing/TrialEndedGate';
import { MfaChallengeGate } from '@/components/legal/MfaChallengeGate';
import { PlatformOwnerNotice, SupportAccessBanner, isPlatformOwnerOnly } from '@/components/PlatformOwnerNotice';
import { isSupportLogin } from '@/lib/supportAccess';
import { SetPasswordPrompt } from '@/features/auth/components/SetPasswordPrompt';
import { HiddenPageGuard } from './HiddenPageGuard';

/**
 * useCurrentUser, scoped to the tenant of the current subdomain: a signed-in
 * profile belonging to a DIFFERENT tenant is treated as no user at all, so a
 * studioaviv admin bounces to /login on creativeballet instead of getting its
 * admin shell. The single exception is the super_admin platform-owner role,
 * which works on every subdomain; see isMemberOfTenant. Only enforced once
 * tenant config resolves — an unresolved subdomain keeps the previous
 * role-only behaviour rather than locking everyone out.
 */
function useTenantScopedUser() {
  const { user, isLoading } = useCurrentUser();
  const { tenant, isLoading: tenantLoading } = useTenantQuery();

  const crossTenant = !!user && !!tenant && !isMemberOfTenant(user, tenant.id);
  usePlatformViewLog(crossTenant ? null : user, tenant?.id);
  return {
    user: crossTenant ? null : user,
    isLoading: isLoading || tenantLoading,
  };
}

/**
 * Loading state component used by all route guards
 * Shows accessible loading indicator with proper ARIA attributes
 */
function LoadingState() {
  const { t } = useTranslation();
  return (
    <div
      className="flex items-center justify-center min-h-screen"
      role="status"
      aria-busy="true"
      aria-label={t('common.loading')}
    >
      <p>{t('common.loading')}</p>
    </div>
  );
}

/**
 * Path + search so OAuth callbacks (and similar) survive a login redirect, and a place on the page
 * (/admin/help#help-import). Any other hash can hold sign-in details, so it is left out.
 */
export function returnToFromLocation(location: Pick<ReturnType<typeof useLocation>, 'pathname' | 'search' | 'hash'>): string {
  const place = /^#[\w-]{1,60}$/.test(location.hash) ? location.hash : '';
  return `${location.pathname}${location.search}${place}`;
}

/**
 * AdminRoute: requires role to include 'tenant_admin'
 */
export function AdminRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useTenantScopedUser();
  const location = useLocation();

  if (isLoading) {
    return <LoadingState />;
  }

  if (isPlatformOwnerOnly(user)) {
    // The platform owner enters a studio's admin only through the confirm step,
    // which signs in as the studio's OpalSwift support login (logged).
    return <PlatformOwnerNotice />;
  }

  if (user && isSupportLogin(user)) {
    // OpalSwift support: the studio's own two-step and terms steps are for the
    // studio's people, and this login never gets a password.
    return (
      <>
        <SupportAccessBanner />
        <HiddenPageGuard>{children}</HiddenPageGuard>
      </>
    );
  }

  if (!user || !user.role.includes('tenant_admin')) {
    return <Navigate to="/login" state={{ from: returnToFromLocation(location) }} replace />;
  }

  return (
    <MfaChallengeGate>
      <PlatformTermsGate>
        <TrialEndedGate>
          <HiddenPageGuard>{children}</HiddenPageGuard>
        </TrialEndedGate>
        <SetPasswordPrompt required />
      </PlatformTermsGate>
    </MfaChallengeGate>
  );
}

/**
 * TeacherRoute: requires the teacher role ('staff', given when a teacher the
 * studio added signs in with their email; see link_my_teacher_login).
 */
export function TeacherRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useTenantScopedUser();
  const location = useLocation();

  if (isLoading) {
    return <LoadingState />;
  }

  if (isPlatformOwnerOnly(user)) {
    // Studio pages are for the studio's own people, not the platform owner.
    return <PlatformOwnerNotice />;
  }

  if (!user || !hasTeacherRole(user.role)) {
    return <Navigate to="/login" state={{ from: returnToFromLocation(location) }} replace />;
  }

  return (
    <>
      {children}
      <SetPasswordPrompt />
    </>
  );
}

/**
 * ParentRoute: requires a parent portal role (parent, guardian, or account_holder)
 */
export function ParentRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useTenantScopedUser();
  const location = useLocation();

  if (isLoading) {
    return <LoadingState />;
  }

  if (isPlatformOwnerOnly(user)) {
    // Studio pages are for the studio's own people, not the platform owner.
    return <PlatformOwnerNotice />;
  }

  if (!user || !hasParentRole(user.role)) {
    return <Navigate to="/login" state={{ from: returnToFromLocation(location) }} replace />;
  }

  return (
    <>
      {children}
      <SetPasswordPrompt />
    </>
  );
}

/**
 * SuperAdminRoute: requires role to include 'super_admin'
 */
export function SuperAdminRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useTenantScopedUser();
  const location = useLocation();

  if (isLoading) {
    return <LoadingState />;
  }

  if (!user || !user.role.includes('super_admin')) {
    return <Navigate to="/login" state={{ from: returnToFromLocation(location) }} replace />;
  }

  return (
    <>
      {children}
      <SetPasswordPrompt />
    </>
  );
}

/**
 * StudentRoute: requires role to include 'student' or 'adult_student'
 */
export function StudentRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useTenantScopedUser();
  const location = useLocation();

  if (isLoading) {
    return <LoadingState />;
  }

  const hasStudentRole = user?.role.some((r: string) =>
    ['student', 'adult_student'].includes(r)
  );

  if (isPlatformOwnerOnly(user)) {
    return <PlatformOwnerNotice />;
  }

  if (!user || !hasStudentRole) {
    return <Navigate to="/login" state={{ from: returnToFromLocation(location) }} replace />;
  }

  return (
    <>
      {children}
      <SetPasswordPrompt />
    </>
  );
}
