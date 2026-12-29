import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { zipSync, strToU8 } from 'fflate';
import type { PaymentLogRow } from '@shared/schemas';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { PaymentReceiptService } from '@/features/receipts/paymentReceiptService';
import { buildAccountantCsv } from '../lib/accountantExport';
import { csvLanguageFromApp, csvT } from '../lib/csvLanguage';
import { fetchReceiptFile, missingFromFile, receiptFileNames, summariseReceipts } from './receiptsDownload';

/** Files fetched at once: enough to be quick, few enough for a phone. */
const AT_ONCE = 4;

export interface ReceiptsZipDone {
  file: File;
  name: string;
  /** Receipts meant for the file that couldn't be fetched, even after trying again. */
  missing: PaymentLogRow[];
}

/**
 * One file with the receipts of these payments and the list of them (owner, 24 and 26 Dec 2026).
 * Used by "Receipts for your accountant" (a month or a year) and Finance > Receipts (what the
 * search and filters show, or what is ticked). The list inside the file holds exactly these rows.
 */
export function useReceiptsZip() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const k = (key: string, opts?: Record<string, unknown>) => t(`finance.receipts_download.${key}`, opts ?? {});
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [done, setDone] = useState<ReceiptsZipDone | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (rows: readonly PaymentLogRow[], periodLabel: string) => {
    if (!tenant) return;
    const summary = summariseReceipts(rows, tenant);
    setError(null);
    setDone(null);
    setProgress({ done: 0, of: summary.inFile.length });
    try {
      const files: Record<string, Uint8Array> = {};
      const urls = summary.inFile.length ? await PaymentReceiptService.fileUrls(summary.inFile) : new Map<string, string>();
      const names = receiptFileNames(rows, k('receipt_word'));
      const queue = rows.filter((r) => urls.has(r.id));
      const got = new Set<string>();
      let count = 0;
      const worker = async () => {
        for (let r = queue.shift(); r; r = queue.shift()) {
          const bytes = await fetchReceiptFile(urls.get(r.id)!);
          if (bytes) {
            files[names.get(r.id)!] = bytes;
            got.add(r.id);
          }
          count += 1;
          setProgress({ done: count, of: urls.size });
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));

      // A receipt meant for the file that couldn't be fetched is never left out silently: the
      // list inside the file and the screen both name it (coordinator for the owner, 29 Dec 2026).
      const missing = missingFromFile(rows, summary.inFile, got);
      const csv = buildAccountantCsv(rows as PaymentLogRow[], {
        tenant,
        t: await csvT(i18n, csvLanguageFromApp(i18n.language)),
        receiptsFile: { inFile: new Set(summary.inFile), missing: new Set(missing.map((r) => r.id)) },
      });
      files[`${k('list_name', { period: periodLabel })}.csv`] = strToU8(csv);
      const name = `${k('file_name', { period: periodLabel })}.zip`;
      const zip = zipSync(files, { level: 0 });
      const file = new File([zip], name, { type: 'application/zip' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      setDone({ file, name: name.replace(/\.zip$/, ''), missing });
    } catch {
      setError(k('failed'));
    } finally {
      setProgress(null);
    }
  };

  return { download, progress, done, error, busy: progress !== null };
}

/**
 * After a download: what was downloaded, any receipt that couldn't be added (named, with Try
 * again), and "Send it to your accountant" (the phone's own sharing).
 */
export function ReceiptsZipResult({
  done,
  busy,
  onTryAgain,
}: {
  done: ReceiptsZipDone;
  busy: boolean;
  onTryAgain: () => void;
}) {
  const { t } = useTranslation();
  const k = (key: string, opts?: Record<string, unknown>) => t(`finance.receipts_download.${key}`, opts ?? {});
  const canShare =
    typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [done.file] });
  const share = async () => {
    await navigator.share({ files: [done.file], title: done.name }).catch(() => undefined);
  };
  return (
    <div className="space-y-2 border-t pt-3">
      <p role="status" className="text-sm">✓ {k('downloaded', { name: done.name })}</p>
      {done.missing.length > 0 && (
        <div role="alert" className="alert-error space-y-2 text-sm">
          <p>
            {k('missing', {
              count: done.missing.length,
              numbers: done.missing.map((r) => r.external_document_number ?? r.person?.name ?? '').filter(Boolean).join(', '),
            })}
          </p>
          <Button variant="secondary" onClick={onTryAgain} disabled={busy}>{k('try_again')}</Button>
        </div>
      )}
      {canShare && (
        <>
          <Button variant="primary" className="w-full" onClick={share}>{k('send')}</Button>
          <p className="text-xs text-muted-foreground">{k('send_hint')}</p>
        </>
      )}
    </div>
  );
}
