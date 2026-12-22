import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { Language } from '@shared/i18n/languages';
import { useCsvLanguage } from '../lib/csvLanguage';
import { CsvLanguageSelect } from './CsvLanguageSelect';

export interface ExportFile {
  key: string;
  label: string;
  /** Downloads this file in the chosen language. */
  onDownload?: (language: Language) => void | Promise<void>;
  /** A file with its own choices (e.g. the accountant's period): shown instead of a Download button. */
  render?: (language: Language) => ReactNode;
}

/**
 * One "Export" button (audit C10). It opens a small box that asks which file (when there is
 * more than one) and its language, prefilled with the app's language, then downloads it.
 */
export function ExportPanel({ files }: { files: ExportFile[] }) {
  const { t, i18n } = useTranslation();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [fileKey, setFileKey] = useState(files[0]?.key ?? '');
  const { language, setLanguage } = useCsvLanguage(i18n.language);
  const [busy, setBusy] = useState(false);
  const file = files.find((f) => f.key === fileKey) ?? files[0];
  if (!file) return null;

  const download = async () => {
    if (!file.onDownload) return;
    setBusy(true);
    try {
      await file.onDownload(language);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <Button variant="outline" aria-expanded={open} aria-controls={`${ids}-box`} onClick={() => setOpen((v) => !v)}>
        {t('finance.export.button')}
      </Button>
      {open && (
        <div id={`${ids}-box`} className="space-y-3 rounded border border-gray-200 bg-white p-4">
          <div className="flex flex-wrap items-end gap-3">
            {files.length > 1 && (
              <label className="block text-sm" htmlFor={`${ids}-file`}>
                <span className="mb-1 block font-medium">{t('finance.export.which_file')}</span>
                <select
                  id={`${ids}-file`}
                  className="rounded border px-3 py-2"
                  value={file.key}
                  onChange={(e) => setFileKey(e.target.value)}
                >
                  {files.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <CsvLanguageSelect value={language} onChange={setLanguage} />
            {file.onDownload && (
              <Button variant="primary" disabled={busy} onClick={() => void download()}>
                {busy ? t('common.loading') : t('common.download')}
              </Button>
            )}
          </div>
          {file.render?.(language)}
        </div>
      )}
    </div>
  );
}
