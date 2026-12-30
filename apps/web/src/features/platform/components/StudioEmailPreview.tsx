import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { sendStudioTipTest } from '@/features/platform/services/studioEmailService';
import { LANGUAGES, languageOf, type Language } from '@shared/i18n/languages';
import { EXAMPLE_STEPS_LEFT, studioTipEmail } from '@shared/studioTipEmail';
import type { StudioTip } from '@shared/studioTips';

/** "See email": the very email that studios get, in each language, and "Send me a test". */
export function StudioEmailPreview({ tip, onClose }: { tip: StudioTip; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [lang, setLang] = useState<Language>(() => languageOf(i18n.language, 'en'));
  const email = studioTipEmail({ tip, lang, baseUrl: window.location.origin, stopUrl: '#', stepsLeft: EXAMPLE_STEPS_LEFT });
  const test = useMutation({ mutationFn: () => sendStudioTipTest(tip, lang) });
  const result = test.data;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`platform_emails.tip.${tip}`)}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('platform_emails.language')}>
          {LANGUAGES.filter((l) => l.live).map((l) => (
            <Button
              key={l.code}
              type="button"
              size="sm"
              variant={l.code === lang ? 'default' : 'outline'}
              aria-pressed={l.code === lang}
              onClick={() => {
                setLang(l.code);
                test.reset();
              }}
            >
              <span lang={l.code}>{l.nativeName}</span>
            </Button>
          ))}
        </div>
        <p className="text-sm">
          {t('platform_emails.subject')} <bdi className="font-semibold">{email.subject}</bdi>
        </p>
        <iframe title={t(`platform_emails.tip.${tip}`)} sandbox="" srcDoc={email.html} className="h-[50vh] w-full rounded border bg-white" />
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
      </DialogContent>
    </Dialog>
  );
}
