import { createContext, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import i18n from '@/i18n/i18n';
import { useAuthSession } from '@/hooks/useAuth';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useTenantQuery } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import queryClient from '@/lib/query-client';
import { consumeLangParam, resolveEffectiveLanguage } from '@/lib/resolve-language';
import { DocumentLanguageSync } from '@/components/DocumentLanguageSync';
import type { UserProfile } from '@/types/auth';
import { parseLanguage, parseLiveLanguage, type Language } from '@shared/i18n/languages';
import { queryKeys } from '@/lib/queryKeys';
import { localStore } from '@/lib/browserStorage';
import { studioLanguageFromPage } from '@/lib/pageStudio';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => Promise<void>;
}

export const LanguageContext = createContext<LanguageContextType | null>(null);

function readStoredLanguage(): Language | null {
  const stored = localStore.getItem('language');
  return parseLanguage(stored);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const { tenant, isLoading: tenantLoading } = useTenantQuery();
  const { session, isLoading: sessionLoading } = useAuthSession();
  const { user, isProfileChecked, isLoading: profileLoading } = useCurrentUser();

  const [language, setLanguageState] = useState<Language>(
    () => consumeLangParam() ?? readStoredLanguage() ?? parseLiveLanguage(studioLanguageFromPage()) ?? 'en',
  );

  // Hydrate from profile/tenant once per auth session — not on every profile refetch.
  const hydratedSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isProfileChecked) return;
    if (session?.user && profileLoading) return;
    // Wait for the studio: deciding before its default language is known locked in English
    // for the rest of the visit (bug 25 Dec 2026).
    if (tenantLoading) return;
    // And for the sign-in: the studio can now be known first (it comes with the page), and a
    // signed-in person must not be decided on as a guest.
    if (sessionLoading) return;

    const sessionKey = session?.user?.id ?? 'guest';
    if (hydratedSessionRef.current === sessionKey) return;
    hydratedSessionRef.current = sessionKey;

    const resolved = resolveEffectiveLanguage({
      profileLanguage: user?.language,
      tenantDefault: tenant?.language_default,
      isAuthenticated: Boolean(session?.user),
      isProfileChecked,
    });

    setLanguageState((resolved ?? 'en') as Language);
    localStore.setItem('language', resolved);
  }, [
    isProfileChecked,
    profileLoading,
    session?.user,
    user?.language,
    tenant?.language_default,
    tenantLoading,
    sessionLoading,
  ]);

  useEffect(() => {
    if (i18n.language !== language) {
      void i18n.changeLanguage(language);
    }
  }, [language]);

  const setLanguage = useCallback(
    async (lang: Language) => {
      setLanguageState(lang);
      await i18n.changeLanguage(lang);
      localStore.setItem('language', lang);

      const userId = session?.user?.id;
      if (user && userId) {
        queryClient.setQueryData<UserProfile | null>(queryKeys.currentUser(userId), (old: UserProfile | null | undefined) =>
          old ? { ...old, language: lang } : old,
        );

        const { error } = await supabase
          .from('user_profiles')
          .update({ language: lang })
          .eq('id', user.id);

        if (error) {
          console.warn('Failed to persist language preference:', error.message);
        }
      }
    },
    [user, session?.user?.id],
  );

  return (
    <LanguageContext.Provider value={{ language, setLanguage }}>
      <DocumentLanguageSync />
      {children}
    </LanguageContext.Provider>
  );
}
