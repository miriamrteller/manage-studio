import { useTranslation } from 'react-i18next';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import type { OwnerTestResult } from '@/features/platform/services/studioEmailService';

/** "Send me a test", and what became of it. Give it a `key` of what it tests, so an old answer never stays. */
export function OwnerTestButton({ send }: { send: () => Promise<OwnerTestResult> }) {
  const { t } = useTranslation();
  const test = useMutation({ mutationFn: send });
  const result = test.data;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" onClick={() => test.mutate()} isLoading={test.isPending} disabled={test.isPending}>
        {t('platform_emails.send_test')}
      </Button>
      <p role="status" className={`text-sm ${result && !result.ok ? 'text-destructive' : ''}`}>
        {result &&
          (result.ok
            ? t('auto_emails.test_sent', { email: result.to })
            : t(result.reason === 'daily_limit' ? 'auto_emails.test_limit' : 'auto_emails.test_failed'))}
      </p>
    </div>
  );
}
