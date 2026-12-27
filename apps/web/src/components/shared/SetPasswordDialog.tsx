import { realLoginEmail } from '@shared/studioLogin';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useCaptcha } from '@/components/captcha/useCaptcha';
import { Input } from '@/components/ui/input';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { useAuthSession } from '@/hooks/useAuth';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { createSetPasswordFormSchema, type SetPasswordForm } from '@/schemas';
import { setLoginPassword } from '@/features/auth/lib/setLoginPassword';
import { sessionUsedPassword } from '@/features/auth/lib/sessionAuthMethod';
import { resolveAuthErrorMessage } from '@/lib/authErrors';
import { bindFormSubmit } from '@/lib/bindFormSubmit';

interface SetPasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Wording for the "set a password" case (defaults to the settings wording). */
  setTitle?: string;
  setDescription?: string;
  cancelLabel?: string;
  onSaved?: () => void;
  /**
   * The person must set a password before going on: no cancel button, and
   * Escape or a click outside does not close it. It closes once saved.
   */
  required?: boolean;
}

export function SetPasswordDialog({
  open,
  onOpenChange,
  setTitle,
  setDescription,
  cancelLabel,
  onSaved,
  required = false,
}: SetPasswordDialogProps) {
  const { t } = useTranslation();
  const { session } = useAuthSession();
  const { user } = useCurrentUser();
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const requiresCurrentPassword = sessionUsedPassword(session);
  // Checking the current password is a sign-in, which Supabase CAPTCHA covers.
  const captcha = useCaptcha();
  const schema = useMemo(
    () => createSetPasswordFormSchema(t, requiresCurrentPassword),
    [requiresCurrentPassword, t],
  );

  const form = useForm<SetPasswordForm>({
    resolver: zodResolver(schema),
    mode: 'onSubmit',
    reValidateMode: 'onChange',
    defaultValues: {
      currentPassword: '',
      password: '',
      confirmPassword: '',
    },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      currentPassword: '',
      password: '',
      confirmPassword: '',
    });
    setSubmitError(null);
  }, [form, open]);

  const onSubmit = async (data: SetPasswordForm) => {
    if (requiresCurrentPassword && !captcha.ready) return;
    if (!user?.email) {
      setSubmitError(t('pages.portal.password.error_no_email'));
      return;
    }

    setSaving(true);
    setSubmitError(null);

    try {
      await setLoginPassword({
        email: user.email,
        password: data.password,
        currentPassword: data.currentPassword?.trim() || undefined,
        captchaToken: captcha.authOptions().captchaToken,
      });
      onSaved?.();
      onOpenChange(false);
      form.reset();
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (requiresCurrentPassword && message.toLowerCase().includes('invalid login credentials')) {
        setSubmitError(t('pages.portal.password.error_current_invalid'));
      } else {
        setSubmitError(resolveAuthErrorMessage(message, t, 'pages.portal.password.error_save'));
      }
    } finally {
      setSaving(false);
      if (requiresCurrentPassword) captcha.reset();
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    // Required: only saving closes it (onSubmit calls onOpenChange directly).
    if (!nextOpen && required) return;
    if (!nextOpen) {
      form.reset();
      setSubmitError(null);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>
            {requiresCurrentPassword
              ? t('pages.portal.password.change_title')
              : (setTitle ?? t('pages.portal.password.set_title'))}
          </DialogTitle>
          <DialogDescription>
            {requiresCurrentPassword
              ? t('pages.portal.password.change_description')
              : (setDescription ?? t('pages.portal.password.set_description'))}
          </DialogDescription>
        </DialogHeader>

        {user?.email && (
          <p className="text-sm text-muted-foreground">
            {t('pages.portal.password.account_email', { email: realLoginEmail(user) })}
          </p>
        )}

        {submitError && (
          <p className="text-sm text-red-600" role="alert">
            {submitError}
          </p>
        )}

        <form
          method="post"
          noValidate
          onSubmit={bindFormSubmit(form.handleSubmit, onSubmit)}
          className="space-y-4"
        >
          {requiresCurrentPassword && (
            <FormField
              control={form.control}
              name="currentPassword"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>{t('pages.portal.password.current')}</FormLabel>
                  <FormControl>
                    <Input
                      type="password"
                      autoComplete="current-password"
                      disabled={saving}
                      {...field}
                    />
                  </FormControl>
                  {fieldState.error?.message ? (
                    <FormMessage>{fieldState.error.message}</FormMessage>
                  ) : null}
                </FormItem>
              )}
            />
          )}

          <FormField
            control={form.control}
            name="password"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel>{t('pages.portal.password.new')}</FormLabel>
                <FormDescription>{t('pages.portal.password.requirements')}</FormDescription>
                <FormControl>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    disabled={saving}
                    {...field}
                  />
                </FormControl>
                {fieldState.error?.message ? (
                  <FormMessage>{fieldState.error.message}</FormMessage>
                ) : null}
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="confirmPassword"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormLabel>{t('pages.portal.password.confirm')}</FormLabel>
                <FormControl>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    disabled={saving}
                    {...field}
                  />
                </FormControl>
                {fieldState.error?.message ? (
                  <FormMessage>{fieldState.error.message}</FormMessage>
                ) : null}
              </FormItem>
            )}
          />

          {requiresCurrentPassword && captcha.widget}
          {requiresCurrentPassword && captcha.unavailable && (
            <p className="text-sm text-gray-700" role="status">{t('common.check_unavailable_password_change')}</p>
          )}

          <div className="flex justify-end gap-3 pt-2">
            {!required && (
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={saving}
              >
                {cancelLabel ?? t('pages.portal.password.cancel')}
              </Button>
            )}
            <Button type="submit" disabled={saving || (requiresCurrentPassword && !captcha.ready)}>
              {saving ? t('pages.portal.password.saving') : t('pages.portal.password.save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
