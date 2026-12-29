import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { FEATURES } from '@shared/index';
import { Button } from '@/components/ui/button';
import { SETUP_GUIDE_PATH } from '@/components/Navigation/navigationConfig';
import { FinanceImport } from '@/features/finance-admin/import/FinanceImport';
import { ClientImport } from '@/features/students/import/ClientImport';
import { readSpreadsheet, SpreadsheetError } from '@/features/finance-admin/import/readSpreadsheet';
import { SavedSheetsList } from '@/features/saved-sheets/SavedSheetsList';
import { SavedSheetUploadNote } from '@/features/saved-sheets/SavedSheetUploadNote';
import { useSaveSheet } from '@/features/saved-sheets/useSaveSheet';
import type { SavedSheet } from '@/features/saved-sheets/savedSheetsService';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useHasFeature } from '@/hooks/useHasFeature';
import { startUpload, type UploadAttempt } from '@/lib/uploadLog';
import { ImportStartHere } from './ImportStartHere';
import { sortedAsLastTime, sortTabs, tabsInOrder, type SortedTab, type TabKind } from './sortTabs';

type Stage = { at: 'choose' } | { at: 'tabs' } | { at: 'importing'; index: number } | { at: 'done' };

/**
 * The Import page (owner, 24 Dec 2026: one place for every sheet), the only one since 28 Dec 2026.
 * One file, any number of tabs: each tab is sorted into clients or money (prefilled, the studio can
 * change it), then each goes through its own import, clients first. Payments link to clients by
 * themselves whichever comes first. Every file chosen is kept under "Your saved sheets".
 */
export function MagicImport() {
  const { t } = useTranslation();
  // Opened from the set-up checklist: a way back to it (owner, 28 Dec 2026).
  const fromSetup = useSearchParams()[0].get('from') === 'setup';
  const { profile } = useEntityLabels();
  const projects = useHasFeature().hasFeature(FEATURES.billing.quotes);
  const ownColumns = useIsReleased()('own_columns');
  const saveSheet = useSaveSheet();
  /** The file being imported, the copy kept of it, and, on Import again, how it went last time. */
  const [chosen, setChosen] = useState<{ file: File; keptSheet: Promise<string | null>; saved?: SavedSheet } | null>(null);
  const [tabs, setTabs] = useState<SortedTab[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'choose' });
  // Upload log: the file read and the sorting of its tabs (each tab's import records its own).
  const attemptRef = useRef<UploadAttempt | null>(null);

  const handleFile = async (file: File | undefined, saved?: SavedSheet) => {
    setReadError(null);
    setStage({ at: 'choose' });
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
        `clients: ${sorted.filter((s) => s.kind === 'clients').length}; money: ${sorted.filter((s) => s.kind === 'money').length}`,
      );
      attempt.finish();
      setChosen({ file, keptSheet, saved });
      setTabs(sorted);
      setStage({ at: 'tabs' });
    } catch (err) {
      const code = err instanceof SpreadsheetError ? err.code : 'unreadable';
      attempt.fail('file_read', err, t(`finance.import.error_${code}`));
      setReadError(t(`finance.import.error_${code}`));
    }
  };

  const queue = tabsInOrder(tabs);
  const setKind = (name: string, kind: TabKind) => setTabs((prev) => prev.map((tab) => (tab.name === name ? { ...tab, kind } : tab)));
  const next = (index: number) => setStage(index + 1 < queue.length ? { at: 'importing', index: index + 1 } : { at: 'done' });

  return (
    <div className="space-y-8 p-4">
      <section className="space-y-2">
        {fromSetup && (
          <Link to={SETUP_GUIDE_PATH} className="text-sm font-medium text-primary underline">
            {t('import_page.back_to_setup')}
          </Link>
        )}
        <h1 className="text-3xl font-bold">{t('import_page.title')}</h1>
        <p className="text-gray-600">{t('import_page.intro')}</p>
        <p className="text-sm text-gray-600">{t('finance.import.google_sheets_hint')}</p>
      </section>

      <ImportStartHere />

      <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="note">
        <p>{t(ownColumns ? 'clients_import.notice_permission_own' : 'clients_import.notice_permission')}</p>
        <p>{t('finance.import.notice_permission')}</p>
        <p>{t('clients_import.notice_no_email')}</p>
        <p>{t('finance.import.notice_history')}</p>
      </div>

      <details className="rounded border p-4 text-sm">
        <summary className="cursor-pointer font-medium">{t('import_page.client_sheet_title')}</summary>
        <div className="mt-3 space-y-2 text-gray-600">
          <p>{t(profile.familyAccounts ? 'clients_import.intro_families' : 'clients_import.intro')}</p>
          {projects && <p>{t('clients_import.shoots_hint')}</p>}
        </div>
      </details>

      <section className="space-y-3">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('finance.import.choose_file')}</span>
          <input
            type="file"
            accept=".csv,.xlsx,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </label>
        <SavedSheetUploadNote />
        {readError && (
          <div className="alert-error" role="alert">
            {readError}
          </div>
        )}
      </section>

      {/* Out of the way while a file is being imported: its tabs show here instead. */}
      {(stage.at === 'choose' || stage.at === 'done') && (
        <SavedSheetsList onImportAgain={(file, saved) => void handleFile(file, saved)} />
      )}

      {stage.at === 'tabs' && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{t('import_page.tabs_title', { count: tabs.length })}</h2>
          <p className="text-sm text-gray-600">{t('import_page.tabs_hint')}</p>
          <ul className="space-y-2 text-sm">
            {tabs.map((tab) => (
              <li key={tab.name} className="flex flex-wrap items-center gap-3 rounded border p-3">
                <span className="min-w-[8rem] font-medium" dir="auto">
                  {tab.name}
                </span>
                <span className="text-gray-600">{t('finance.import.rows_count', { count: tab.rows })}</span>
                <select
                  className="rounded border px-2 py-1"
                  aria-label={t('import_page.kind_for', { tab: tab.name })}
                  value={tab.kind}
                  onChange={(e) => setKind(tab.name, e.target.value as TabKind)}
                >
                  <option value="clients">{t('import_page.kind.clients')}</option>
                  <option value="money">{t('import_page.kind.money')}</option>
                  <option value="skip">{t('import_page.kind.skip')}</option>
                </select>
              </li>
            ))}
          </ul>
          <Button type="button" variant="primary" disabled={queue.length === 0} onClick={() => setStage({ at: 'importing', index: 0 })}>
            {t('import_page.start', { count: queue.length })}
          </Button>
        </section>
      )}

      {stage.at === 'importing' && chosen && queue[stage.index] && (
        <section className="space-y-4">
          <p className="text-sm font-medium text-gray-600">
            {t('import_page.tab_progress', { at: stage.index + 1, total: queue.length })}
          </p>
          <h2 className="text-2xl font-semibold" dir="auto">
            {queue[stage.index].name} · {t(`import_page.kind.${queue[stage.index].kind}`)}
          </h2>
          {queue[stage.index].kind === 'clients' ? (
            <ClientImport
              key={`${stage.index}-${queue[stage.index].name}`}
              part={{ mode: 'tab', ...chosen, tabName: queue[stage.index].name, onDone: () => next(stage.index) }}
            />
          ) : (
            <FinanceImport
              key={`${stage.index}-${queue[stage.index].name}`}
              part={{ mode: 'tab', ...chosen, tabName: queue[stage.index].name, onDone: () => next(stage.index) }}
            />
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => next(stage.index)}>
            {t('import_page.skip_tab')}
          </Button>
        </section>
      )}

      {stage.at === 'done' && (
        <section className="space-y-2 rounded border border-green-200 bg-green-50 p-4" role="status">
          <h2 className="text-xl font-semibold">{t('import_page.all_done')}</h2>
          <p className="text-sm">{t('import_page.all_done_hint')}</p>
          {fromSetup && (
            <Link to={SETUP_GUIDE_PATH} className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 outline-offset-2">
              {t('import_page.continue_setup')}
            </Link>
          )}
        </section>
      )}

      <FinanceImport part={{ mode: 'extras' }} />
      <ClientImport part={{ mode: 'extras' }} />
    </div>
  );
}
