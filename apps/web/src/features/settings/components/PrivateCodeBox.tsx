import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { claimPrivateOffer } from '@/services/platformPlan';
import { parsePrivateCode } from '@shared/platformPlan';

/** "I have a code" on the plan page: one line until it is pressed. */
export function PrivateCodeBox() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);

  const claim = useMutation({
    mutationFn: async () => {
      const code = parsePrivateCode(typed);
      const answer = code ? await claimPrivateOffer(code) : 'unknown_code';
      if (answer !== 'ok') throw new Error(t(`settings.platform_plan.code_${answer}`));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.myPrivateOffer(tenant?.id) }),
    onError: (err: Error) => setError(friendlyError(err, t)),
  });

  if (!open) {
    return (
      <button type="button" className="text-sm underline" onClick={() => setOpen(true)}>
        {t('settings.platform_plan.have_code')}
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setError(null);
        claim.mutate();
      }}
    >
      <label className="block text-sm font-medium" htmlFor="private-code">{t('settings.platform_plan.code_label')}</label>
      <div className="flex flex-wrap gap-2">
        <input
          id="private-code"
          dir="ltr"
          autoComplete="off"
          className="form-input"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-describedby={error ? 'private-code-error' : undefined}
        />
        <Button type="submit" variant="outline" disabled={!typed.trim() || claim.isPending} isLoading={claim.isPending}>
          {t('settings.platform_plan.code_use')}
        </Button>
      </div>
      {error && <p id="private-code-error" className="text-sm text-destructive" role="alert">{error}</p>}
    </form>
  );
}
