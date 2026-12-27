import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { FinanceImport } from '@/features/finance-admin/import/FinanceImport';
import { ClientImport } from '@/features/students/import/ClientImport';
import { readSpreadsheet, SpreadsheetError } from '@/features/finance-admin/import/readSpreadsheet';
import { startUpload, type UploadAttempt } from '@/lib/uploadLog';
import { ImportStartHere } from './ImportStartHere';
import { sortTabs, tabsInOrder, type SortedTab, type TabKind } from './sortTabs';

type Stage = { at: 'choose' } | { at: 'tabs' } | { at: 'importing'; index: number } | { at: 'done' };

/**
 * The Import page (owner, 24 Dec 2026: one place for every sheet). One file, any number of tabs:
 * each tab is sorted into clients or money (prefilled, the studio can change it), then each goes
 * through its own import, clients first. Payments link to clients by themselves whichever comes
 * first. Today's Clients and Money import pages stay as they are.
 */
export function MagicImport() {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [tabs, setTabs] = useState<SortedTab[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'choose' });
  // Upload log: the file read and the sorting of its tabs (each tab's import records its own).
  const attemptRef = useRef<UploadAttempt | null>(null);

  const handleFile = async (chosen: File | undefined) => {
    setReadError(null);
    setStage({ at: 'choose' });
    if (!chosen) return;
    const attempt = startUpload('mixed_sheet', chosen);
    attemptRef.current = attempt;
    try {
      const sorted = sortTabs(await readSpreadsheet(chosen));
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
      setFile(chosen);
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
        <h1 className="text-3xl font-bold">{t('import_page.title')}</h1>
        <p className="text-gray-600">{t('import_page.intro')}</p>
        <p className="text-sm text-gray-600">{t('finance.import.google_sheets_hint')}</p>
      </section>

      <ImportStartHere />

      <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="note">
        <p>{t('clients_import.notice_permission')}</p>
        <p>{t('finance.import.notice_permission')}</p>
        <p>{t('clients_import.notice_no_email')}</p>
      </div>

      <section className="space-y-3">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('finance.import.choose_file')}</span>
          <input
            type="file"
            accept=".csv,.xlsx,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </label>
        {readError && (
          <div className="alert-error" role="alert">
            {readError}
          </div>
        )}
      </section>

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

      {stage.at === 'importing' && file && queue[stage.index] && (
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
              part={{ mode: 'tab', file, tabName: queue[stage.index].name, onDone: () => next(stage.index) }}
            />
          ) : (
            <FinanceImport
              key={`${stage.index}-${queue[stage.index].name}`}
              part={{ mode: 'tab', file, tabName: queue[stage.index].name, onDone: () => next(stage.index) }}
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
        </section>
      )}

      <FinanceImport part={{ mode: 'extras' }} />
      <ClientImport part={{ mode: 'extras' }} />
    </div>
  );
}
