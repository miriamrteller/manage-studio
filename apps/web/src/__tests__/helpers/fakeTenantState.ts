/**
 * Mutable fake tenant + language for vertical tests. Kept free of app imports
 * so vi.mock factories can load it without import cycles:
 *
 *   vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
 *   vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
 */
export type FakeTenantKind = 'dance' | 'generic' | 'none' | 'photographer' | 'beautician';

/** The fake studio's id; a signed-in test user carries it as tenant_id, as real logins do. */
export const FAKE_TENANT_ID = '00000000-0000-4000-8000-000000000001';

const state: { tenant: Record<string, unknown> | null; language: 'en' | 'he' } = {
  tenant: null,
  language: 'en',
};

export function fakeTenant(kind: FakeTenantKind): Record<string, unknown> | null {
  const base = {
    id: FAKE_TENANT_ID,
    name: 'Test Studio',
    subdomain: 'test',
    language: 'en',
    language_default: 'en',
    country: 'IL',
    currency: 'ILS',
    entity_label_overrides: {},
    enabled_features: [],
  };
  switch (kind) {
    case 'dance':
      return { ...base, business_preset: 'programs', vertical: 'dance-studio' };
    case 'generic':
      return { ...base, business_preset: 'programs', vertical: 'generic' };
    case 'none':
      // Older rows: no skin/vertical at all.
      return { ...base, business_preset: 'programs' };
    case 'beautician':
      return {
        ...base,
        business_preset: 'services',
        vertical: 'beautician',
        profile: { paymentFlow: 'recurring', teachesClasses: false, familyAccounts: false, clientBooking: true },
      };
    case 'photographer':
      return {
        ...base,
        business_preset: 'services',
        vertical: 'photographer',
        profile: { paymentFlow: 'both', teachesClasses: false, familyAccounts: false, clientBooking: true },
      };
  }
}

export function setTenant(kind: FakeTenantKind | null, extra: Record<string, unknown> = {}) {
  const tenant = kind ? fakeTenant(kind) : null;
  state.tenant = tenant ? { ...tenant, ...extra } : null;
}

export function setLanguageState(language: 'en' | 'he') {
  state.language = language;
}

export function tenantHookMock() {
  return {
    useTenant: () => state.tenant,
    useTenantQuery: () => ({ tenant: state.tenant, isLoading: false }),
  };
}

export function languageHookMock() {
  return {
    useLanguage: () => ({
      language: state.language,
      direction: state.language === 'he' ? 'rtl' : 'ltr',
      isRTL: state.language === 'he',
      changeLanguage: () => undefined,
      setLanguage: () => undefined,
    }),
  };
}

