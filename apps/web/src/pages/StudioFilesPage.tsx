import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { askStudioFiles } from '@/services/platformPlan';

type Step = 'start' | 'sending' | 'code' | 'checking' | 'done';

/**
 * /files#<token>: the private link in the emails that carry a studio's files before it is deleted
 * (owner, 31 Dec 2026). No sign-in, because the studio may be closed: the link and a code emailed to
 * the studio's own address open a download that works for 5 minutes. The token is in the fragment,
 * so it never reaches a server log or a Referer. Answers: _shared/studio-files-link.ts.
 */
export default function StudioFilesPage() {
  const { t } = useTranslation();
  const [token] = useState(() => window.location.hash.replace(/^#/, ''));
  const [step, setStep] = useState<Step>('start');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  // One request at a time: a second press while one is on its way does nothing.
  const busy = useRef(false);

  const sendCode = async () => {
    if (busy.current) return;
    busy.current = true;
    setStep('sending');
    setMessage(null);
    const { error } = await askStudioFiles('code', { token });
    busy.current = false;
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      setMessage(t(status === 429 ? 'studio_files.too_many' : 'studio_files.failed'));
      setStep('start');
      return;
    }
    setStep('code');
  };

  const download = async () => {
    if (busy.current) return;
    busy.current = true;
    setStep('checking');
    setMessage(null);
    const { data, error } = await askStudioFiles('get', { token, code });
    busy.current = false;
    if (error || typeof data?.url !== 'string') {
      const status = (error as { context?: { status?: number } } | null)?.context?.status;
      setMessage(t(status === 403 ? 'studio_files.wrong_code' : status === 429 ? 'studio_files.too_many' : status === 404 ? 'studio_files.not_found' : 'studio_files.failed'));
      setStep('code');
      return;
    }
    window.location.assign(data.url);
    setStep('done');
  };

  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) {
    return (
      <section className="mx-auto max-w-lg space-y-3 px-4 py-12">
        <h1 className="text-2xl font-bold">{t('studio_files.title')}</h1>
        <p role="alert">{t('studio_files.not_found')}</p>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-lg space-y-4 px-4 py-12" aria-labelledby="studio-files-title">
      <h1 id="studio-files-title" className="text-2xl font-bold">{t('studio_files.title')}</h1>
      {step === 'start' || step === 'sending' ? (
        <>
          <p>{t('studio_files.intro')}</p>
          <Button type="button" onClick={() => void sendCode()} isLoading={step === 'sending'} disabled={step === 'sending'}>
            {t('studio_files.send_code')}
          </Button>
        </>
      ) : step === 'done' ? (
        <p role="status">{t('studio_files.downloading')}</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void download();
          }}
        >
          <p role="status">{t('studio_files.code_sent')}</p>
          <div className="space-y-1">
            <Label htmlFor="studio-files-code">{t('studio_files.code')}</Label>
            <Input
              id="studio-files-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" isLoading={step === 'checking'} disabled={code.length !== 6 || step === 'checking'}>
              {t('studio_files.download')}
            </Button>
            <Button type="button" variant="outline" onClick={() => void sendCode()}>
              {t('studio_files.send_again')}
            </Button>
          </div>
        </form>
      )}
      {message && <p className="text-sm text-destructive" role="alert">{message}</p>}
      <p className="text-sm text-muted-foreground">{t('studio_files.password_hint')}</p>
    </section>
  );
}
