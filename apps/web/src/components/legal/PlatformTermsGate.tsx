import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { currentPlatformTermsAcceptance, platformTermsVersion, recordLegalAcceptance } from '@/legal/acceptance';
import { useLegalLang } from '@/legal/useLegalLang';
import { useFirstRunStep } from '@/lib/firstRunSteps';
import { isDevSite } from '@/lib/devStudioPicker';

import { queryKeys } from '@/lib/queryKeys';
/**
 * Before a studio admin uses the admin area, someone at the studio must have
 * accepted the current OpalSwift Terms of Service and DPA. Covers studios set
 * up by hand (no signup form). Fails open on errors so a backend hiccup never
 * locks admins out; the acceptance is recorded the next time it loads.
 *
 * Never shown on the dev website (owner, 22 Dec 2026): dev studios are test
 * studios, so the terms count as accepted there for every studio and every
 * terms version. A live build never counts as dev (see isDevSite). Tests pass
 * devSite={false} to cover the box itself.
 */
export function PlatformTermsGate({ children, devSite = isDevSite() }: { children: ReactNode; devSite?: boolean }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const { user } = useCurrentUser();
  const lang = useLegalLang();
  const queryClient = useQueryClient();
  const [checked, setChecked] = useState(false);

  const isSuperAdmin = !!user?.role?.includes('super_admin');
  const enabled = !devSite && !!tenant?.id && !!user && !isSuperAdmin;

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.platformTermsAcceptance(tenant?.id),
    enabled,
    staleTime: 30 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      try {
        return await currentPlatformTermsAcceptance(tenant!.id);
      } catch (err) {
        const version = await platformTermsVersion();
        console.warn('[PlatformTermsGate] acceptance check failed; not blocking', err);
        return { version, accepted: true };
      }
    },
  });

  const accept = useMutation({
    mutationFn: async () => {
      if (!tenant?.id || !data) throw new Error('not ready');
      await recordLegalAcceptance({
        tenantId: tenant.id,
        documents: ['platform_terms', 'dpa', 'opalswift_privacy'],
        version: data.version,
        language: lang,
        role: 'tenant_admin',
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.platformTermsAcceptance(tenant?.id) });
    },
  });

  // What's new and other nice-to-have popups wait until the terms are accepted.
  useFirstRunStep(enabled && (isLoading || (!!data && !data.accepted)));

  if (!enabled || isLoading || !data || data.accepted) return <>{children}</>;

  return (
    <section className="max-w-xl mx-auto my-10 rounded-lg border p-6 space-y-4" aria-labelledby="platform-terms-title">
      <h1 id="platform-terms-title" className="text-xl font-semibold">
        {t('legal.platform_gate.title')}
      </h1>
      <p className="text-sm">{t('legal.platform_gate.body')}</p>
      <ul className="list-disc ps-6 text-sm space-y-1">
        <li>
          <Link to="/legal/platform-terms" target="_blank" rel="noopener noreferrer" className="underline">
            {t('legal.docs.platform_terms')}
          </Link>
        </li>
        <li>
          <Link to="/legal/dpa" target="_blank" rel="noopener noreferrer" className="underline">
            {t('legal.docs.dpa')}
          </Link>
        </li>
        <li>
          <Link to="/legal/opalswift-privacy" target="_blank" rel="noopener noreferrer" className="underline">
            {t('legal.docs.opalswift_privacy')}
          </Link>
        </li>
      </ul>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />
        <span>{t('legal.platform_gate.checkbox')}</span>
      </label>
      {accept.isError && (
        <p className="text-sm text-destructive" role="alert">
          {t('legal.platform_gate.error')}
        </p>
      )}
      <Button variant="primary" disabled={!checked || accept.isPending} onClick={() => accept.mutate()}>
        {t('legal.platform_gate.accept')}
      </Button>
    </section>
  );
}
