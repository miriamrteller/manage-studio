import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useJob } from '../hooks/useJobs';
import { JobService, type JobRow } from '../services/jobService';
import { friendlyError } from '@/lib/userError';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import { localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';

function formatSignedDate(iso: string, language: string): string {
  try {
    return new Date(iso).toLocaleDateString(localeFor(language), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: STUDIO_TIME_ZONE,
    });
  } catch {
    return iso;
  }
}

/**
 * Contract status + "send contract link". Reuses the consent-template /
 * waiver-evidence stack: the active consent template is the contract, merge
 * fields are rendered server-side, and the signed record lands on
 * engagements.waiver_evidence_id.
 */
export function JobContractCard({ job }: { job: JobRow }) {
  const { t, i18n } = useTranslation();
  const { sendContract, isSendingContract, contractError } = useJob(job.engagement_id);
  const [recipient, setRecipient] = useState(job.client_email ?? '');
  // The studio's own words in the contract email (owner, 17 Dec 2026).
  const words = useReleasedEditableEmail('contract_link');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generated, setGenerated] = useState(false);

  const signed = Boolean(job.waiver_evidence_id);
  // The PDF failed at signing (the record is sealed with the sentinels):
  // offer the admin retry, which stores the PDF outside the sealed record.
  const pdfPending = signed && job.contract_pdf_pending && !generated;

  // Signed copies live in the private legal-documents bucket; the edge function
  // checks the admin's tenant and mints a 10-minute signed URL.
  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const { url } = await JobService.signedContractPdfUrl(job.engagement_id);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      setDownloadError(friendlyError(err, t, 'pages.jobs.contract_download_error'));
    } finally {
      setDownloading(false);
    }
  };

  const handleSend = async (event: FormEvent) => {
    event.preventDefault();
    setSentTo(null);
    const email = recipient.trim().toLowerCase();
    if (!email) return;
    try {
      if (!(await words.save())) return;
      await sendContract(email);
      setSentTo(email);
    } catch {
      // contractError is rendered below
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setDownloadError(null);
    try {
      const { url } = await JobService.generateContractPdf(job.engagement_id);
      setGenerated(true);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      setDownloadError(friendlyError(err, t, 'pages.jobs.contract_pdf_generate_error'));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <section className="card p-4 space-y-3" aria-labelledby="job-contract-heading">
      <h2 id="job-contract-heading" className="font-semibold">
        {t('pages.jobs.contract')}
      </h2>
      <p className="text-sm">
        {signed ? (
          <span className="inline-block rounded-full px-2 py-0.5 text-xs bg-green-100 text-green-800">
            {job.contract_signed_at
              ? t('pages.jobs.contract_signed_at', { date: formatSignedDate(job.contract_signed_at, i18n.language) })
              : t('pages.jobs.contract_signed')}
          </span>
        ) : (
          <span className="inline-block rounded-full px-2 py-0.5 text-xs bg-amber-100 text-amber-800">
            {t('pages.jobs.contract_unsigned')}
          </span>
        )}
      </p>

      {signed && (
        <div className="space-y-2">
          {pdfPending ? (
            <>
              <p className="text-sm text-amber-800" role="status">
                {t('pages.jobs.contract_pdf_pending')}
              </p>
              <Button type="button" variant="secondary" size="sm" onClick={() => void handleGenerate()} disabled={generating}>
                {generating ? t('pages.jobs.contract_pdf_generating') : t('pages.jobs.contract_pdf_generate')}
              </Button>
            </>
          ) : (
            <Button type="button" variant="secondary" size="sm" onClick={() => void handleDownload()} disabled={downloading}>
              {downloading ? t('pages.jobs.contract_downloading') : t('pages.jobs.contract_download')}
            </Button>
          )}
          <p className="text-xs text-muted-foreground">{t('pages.jobs.contract_download_hint')}</p>
          <div aria-live="polite">
            {downloadError && (
              <div className="alert-error" role="alert">
                {downloadError}
              </div>
            )}
          </div>
        </div>
      )}

      {!signed && job.job_status !== 'cancelled' && (
        <form onSubmit={handleSend} className="space-y-2">
          {!job.client_email && <p className="text-sm text-muted-foreground">{t('pages.jobs.contract_no_email')}</p>}
          <div className="flex flex-wrap items-end gap-2">
            <div className="grow">
              <label htmlFor="job-contract-recipient" className="block text-sm font-medium mb-1">
                {t('pages.jobs.contract_recipient')}
              </label>
              <input
                id="job-contract-recipient"
                type="email"
                dir="ltr"
                required
                className="w-full border rounded px-3 py-2"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary" disabled={isSendingContract || !recipient.trim()}>
              {isSendingContract ? t('pages.jobs.contract_sending') : t('pages.jobs.contract_send')}
            </Button>
          </div>
          <EditEmailSection ed={words} disabled={isSendingContract} hint={t('email_texts.hint_contract_link')} />
          <p className="text-xs text-muted-foreground">
            {t('pages.jobs.contract_merge_hint')}{' '}
            <Link to="/admin/settings/waivers" className="underline">
              {t('nav.contracts')}
            </Link>
          </p>
          <div aria-live="polite">
            {sentTo && <p className="text-sm text-success">{t('pages.jobs.contract_sent', { email: sentTo })}</p>}
            {contractError && (
              <div className="alert-error" role="alert">
                {friendlyError(contractError, t)}
              </div>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
