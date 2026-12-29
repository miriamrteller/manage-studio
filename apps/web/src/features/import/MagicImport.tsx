import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { FEATURES } from '@shared/index';
import { FoldLine } from '@/components/ui/fold';
import { SETUP_GUIDE_PATH } from '@/components/Navigation/navigationConfig';
import { CheckMatches } from '@/features/finance-admin/import/CheckMatches';
import { ImportedReceipts } from '@/features/finance-admin/import/ImportedReceipts';
import { StillToDo } from '@/features/finance-admin/import/StillToDo';
import { readSpreadsheet, SpreadsheetError } from '@/features/finance-admin/import/readSpreadsheet';
import { SavedSheetsList } from '@/features/saved-sheets/SavedSheetsList';
import { SavedSheetUploadNote } from '@/features/saved-sheets/SavedSheetUploadNote';
import { useSaveSheet } from '@/features/saved-sheets/useSaveSheet';
import type { SavedSheet } from '@/features/saved-sheets/savedSheetsService';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useFold } from '@/hooks/useFold';
import { useHasFeature } from '@/hooks/useHasFeature';
import { startUpload, type UploadAttempt } from '@/lib/uploadLog';
import { ImportFileCard, type ChosenFile } from './ImportFileCard';
import { ImportStartHere } from './ImportStartHere';
import { PastImports } from './PastImports';
import { sortedAsLastTime, sortTabs, type SortedTab } from './sortTabs';

/**
 * The Import page (owner, 24 Dec 2026: one place for every sheet), the only one since 28 Dec 2026.
 * One file, any number of tabs: each tab is sorted into clients or money (prefilled, the studio can
 * change it), then each goes through its own import, clients first. Payments link to clients by
 * themselves whichever comes first. Every file chosen is kept under "Your saved sheets".
 * Everything on it folds to one line (owner, 29 Dec 2026: "need to be able to shrink each one").
 */
export function MagicImport() {
  const { t } = useTranslation();
  // Opened from the set-up checklist: a way back to it (owner, 28 Dec 2026).
  const fromSetup = useSearchParams()[0].get('from') === 'setup';
  const { profile } = useEntityLabels();
  const projects = useHasFeature().hasFeature(FEATURES.billing.quotes);
  const ownColumns = useIsReleased()('own_columns');
  const saveSheet = useSaveSheet();
  /** The files chosen on this visit, the newest first. An earlier one keeps everything done in it. */
  const [files, setFiles] = useState<Array<{ id: number; chosen: ChosenFile; tabs: SortedTab[] }>>([]);
  /** The newest file's tabs are going in, one after the other. */
  const [working, setWorking] = useState(false);
  /** Its tabs are all in or skipped. */
  const [settled, setSettled] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  // How it works is open until there is a file to look at.
  const [howOpen, setHowOpen] = useFold('import.how', files.length === 0);
  const inputId = useId();
  // Upload log: the file read and the sorting of its tabs (each tab's import records its own).
  const attemptRef = useRef<UploadAttempt | null>(null);

  const handleFile = async (file: File | undefined, saved?: SavedSheet) => {
    setReadError(null);
    if (!file) return;
    const attempt = startUpload('mixed_sheet', file);
    attemptRef.current = attempt;
    // Kept before it is read, so a sheet that can't be read yet is kept too. Never blocks the import.
    const keptSheet = saved ? Promise.resolve(saved.id) : saveSheet(file, 'mixed');
    void keptSheet.then((id) => {
      if (id) attempt.set({ saved_sheet_id: id });
    });
    try {
      const sorted = sortedAsLastTime(sortTabs(await readSpreadsheet(file)), saved?.tab_mappings);
      if (sorted.length === 0) {
        attempt.fail('file_read', 'empty_file', t('finance.import.error_empty'));
        setReadError(t('finance.import.error_empty'));
        return;
      }
      attempt.step('file_read', `tabs: ${sorted.length}`);
      attempt.step(
        'tabs_sorted',
        `clients: ${sorted.filter((s) => s.kind === 'clients').length}; money: ${sorted.filter((s) => s.kind === 'money').length}; totals: ${sorted.filter((s) => s.kind === 'skip').length}`,
      );
      attempt.finish();
      setFiles((prev) => [{ id: prev.length, chosen: { file, keptSheet, saved }, tabs: sorted }, ...prev]);
      setWorking(false);
      setSettled(false);
    } catch (err) {
      const code = err instanceof SpreadsheetError ? err.code : 'unreadable';
      attempt.fail('file_read', err, t(`finance.import.error_${code}`));
      setReadError(t(`finance.import.error_${code}`));
    }
  };

  const fileInput = (className?: string) => (
    <input
      id={inputId}
      type="file"
      className={className}
      accept=".csv,.xlsx,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      onChange={(e) => {
        const file = e.target.files?.[0];
        // So the same file can be chosen again after it was corrected.
        if (files.length > 0) e.target.value = '';
        void handleFile(file);
      }}
    />
  );

  return (
    <div className="space-y-4 p-4">
      {fromSetup && (
        <Link to={SETUP_GUIDE_PATH} className="text-sm font-medium text-primary underline">
          {t('import_page.back_to_setup')}
        </Link>
      )}
      <h1 className="text-3xl font-bold">{t('import_page.title')}</h1>

      <FoldLine title={t('import_page.how_title')} open={howOpen} onToggle={setHowOpen}>
        <div className="space-y-4 text-sm">
          <p>{t('import_page.intro')}</p>
          <ImportStartHere />
          <p className="text-gray-600">{t('finance.import.google_sheets_hint')}</p>
          <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-4 text-amber-900" role="note">
            <p>{t(ownColumns ? 'clients_import.notice_permission_own' : 'clients_import.notice_permission')}</p>
            <p>{t('finance.import.notice_permission')}</p>
            <p>{t('clients_import.notice_no_email')}</p>
            <p>{t('finance.import.notice_history')}</p>
          </div>
          <div className="space-y-2">
            <h3 className="font-semibold">{t('import_page.client_sheet_title')}</h3>
            <p className="text-gray-600">{t(profile.familyAccounts ? 'clients_import.intro_families' : 'clients_import.intro')}</p>
            {projects && <p className="text-gray-600">{t('clients_import.shoots_hint')}</p>}
          </div>
        </div>
      </FoldLine>

      {files.map((f, i) => (
        <ImportFileCard
          key={f.id}
          chosen={f.chosen}
          tabs={f.tabs}
          current={i === 0}
          onProgress={(now) => {
            setWorking(now.working);
            setSettled(now.settled);
          }}
        />
      ))}

      {settled && fromSetup && (
        <Link
          to={SETUP_GUIDE_PATH}
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 outline-offset-2"
        >
          {t('import_page.continue_setup')}
        </Link>
      )}

      {files.length === 0 ? (
        <section className="space-y-3 py-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('finance.import.choose_file')}</span>
            {fileInput()}
          </label>
          <SavedSheetUploadNote />
        </section>
      ) : (
        // Out of the way while a file's tabs are going in.
        !working && (
          <label
            htmlFor={inputId}
            className="relative inline-block cursor-pointer rounded text-sm font-medium text-primary underline underline-offset-2 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2"
          >
            {t('import_page.another_file')}
            {fileInput('sr-only')}
          </label>
        )
      )}
      {readError && (
        <div className="alert-error" role="alert">
          {readError}
        </div>
      )}

      <div className="space-y-3">
        <CheckMatches />
        <StillToDo />
        <ImportedReceipts />
        {!working && <SavedSheetsList onImportAgain={(file, saved) => void handleFile(file, saved)} />}
        <PastImports />
      </div>
    </div>
  );
}
