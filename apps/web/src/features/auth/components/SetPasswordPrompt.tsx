import { Suspense, useState } from 'react';
import { lazyPage as lazy } from '@/lib/lazyPage';
import { useFirstRunStep } from '@/lib/firstRunSteps';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuthSession } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { sessionIdOf, sessionUsedPassword } from '@/features/auth/lib/sessionAuthMethod';
import { localStore } from '@/lib/browserStorage';
import { isAfterSignSession } from '@/features/auth/lib/afterSignSession';

// Runs on every signed-in page, but almost everyone has a password, so the dialog loads when it opens.
const SetPasswordDialog = lazy(() =>
  import('@/components/shared/SetPasswordDialog').then((m) => ({ default: m.SetPasswordDialog })),
);

const DISMISSED_KEY = 'opalswift.setPasswordPrompt.dismissedSession';

function dismissedFor(sessionId: string | null): boolean {
  if (!sessionId) return false;
  try {
    return localStore.getItem(DISMISSED_KEY) === sessionId;
  } catch {
    return false;
  }
}

function rememberDismissed(sessionId: string | null) {
  if (!sessionId) return;
  try {
    localStore.setItem(DISMISSED_KEY, sessionId);
  } catch {
    // Storage blocked: the prompt may show again on the next page, which is harmless.
  }
}

export const hasPasswordQueryKey = (userId: string | undefined) => ['my-login-has-password', userId];

/**
 * After sign-in, offers to set a login password to anyone who has none yet
 * (signed in by email link, code or Google). "Not now" hides it until the next
 * sign-in. If the check fails, nothing is shown.
 *
 * `required` (studio admins, owner's ask 30 Nov 2026): it opens straight after
 * sign-in and stays until a password is set, with no "Not now".
 */
export function SetPasswordPrompt({ required = false }: { required?: boolean } = {}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { session } = useAuthSession();
  const sessionId = sessionIdOf(session);
  const userId = session?.user.id;
  const [closed, setClosed] = useState(false);

  // A password sign-in proves there is a password, so there is nothing to ask.
  // Never in the sign-in made after signing a contract: a password would outlast it.
  const needsCheck =
    !!userId && !sessionUsedPassword(session) && !isAfterSignSession(session) &&
    (required || !dismissedFor(sessionId));

  const { data: hasPassword } = useQuery({
    queryKey: hasPasswordQueryKey(userId),
    enabled: needsCheck,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_login_has_password');
      if (error) {
        console.warn('[SetPasswordPrompt] password check failed; not prompting', error.message);
        return true;
      }
      return data === true;
    },
  });

  const open = needsCheck && hasPassword === false && !closed;
  // What's new and other nice-to-have popups wait while this checks or shows.
  useFirstRunStep(open || (needsCheck && hasPassword === undefined));

  // Kept once opened, so closing it goes through the dialog itself.
  const [wasOpen, setWasOpen] = useState(false);
  if (open && !wasOpen) setWasOpen(true);
  if (!open && !wasOpen) return null;

  return (
    <Suspense fallback={null}>
      <SetPasswordDialog
        open={open}
        onOpenChange={(next) => {
          if (next) return;
          if (!required) rememberDismissed(sessionId);
          setClosed(true);
        }}
        required={required}
        setTitle={t('auth.set_password_prompt.title')}
        setDescription={t(
          required ? 'auth.set_password_prompt.description_required' : 'auth.set_password_prompt.description',
        )}
        cancelLabel={t('auth.set_password_prompt.not_now')}
        onSaved={() => queryClient.setQueryData(hasPasswordQueryKey(userId), true)}
      />
    </Suspense>
  );
}
