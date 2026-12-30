import { useEffect, useId, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { FoldBody, FoldChevron, StatePill } from '@/components/ui/fold';
import { FinanceImport } from '@/features/finance-admin/import/FinanceImport';
import { FinanceImportService } from '@/features/finance-admin/import/financeImportService';
import { ClientImport } from '@/features/students/import/ClientImport';
import type { SavedSheet } from '@/features/saved-sheets/savedSheetsService';
import { useTenant } from '@/hooks/useTenant';
import { localStore } from '@/lib/browserStorage';
import { queryKeys } from '@/lib/queryKeys';
import { fileReducer, progressOf, startFile, stateOf } from './fileImport';
import type { ImportPart, TabState } from './importPart';
import type { DateOrder } from './sheetDates';
import type { SortedTab, TabKind } from './sortTabs';

export interface ChosenFile {
  file: File;
  /** The copy kept of it. */
  keptSheet: Promise<string | null>;
  /** On Import again: how it went last time. */
  saved?: SavedSheet;
}

/** Which tabs of the last file were open. "draft:" is cleared when someone else signs in on this device. */
const OPEN_TABS_KEY = 'draft:import-open-tabs';

function openTabsOf(fileName: string): Record<string, boolean> {
  try {
    const kept = JSON.parse(localStore.getItem(OPEN_TABS_KEY) ?? 'null') as { file?: string; open?: Record<string, boolean> } | null;
    return kept?.file === fileName && kept.open ? kept.open : {};
  } catch {
    return {};
  }
}

const TAB_KINDS: TabKind[] = ['clients', 'money', 'skip'];

/**
 * One file on the Import page (owner, 29 Dec 2026: with many tabs the page "gets very big - need
 * to be able to shrink each one"). Every tab is one line: its name, what is in it, how many rows
 * and how it stands. The tab being worked on opens in place, folds with its result once its rows
 * are in, and the next one opens. With every tab in, the whole file folds to one line.
 */
export function ImportFileCard({
  chosen,
  tabs: sorted,
  current,
  onProgress,
}: {
  chosen: ChosenFile;
  tabs: SortedTab[];
  /** The file chosen last. An earlier one folds to its line and keeps everything in it. */
  current: boolean;
  /** `working` while its tabs are going in, one after the other; `settled` once each is in or skipped. */
  onProgress: (now: { working: boolean; settled: boolean }) => void;
}) {
  const { t } = useTranslation();
  const tenantId = useTenant()?.id;
  const fileName = chosen.file.name;
  const [f, act] = useReducer(fileReducer, null, () => startFile(sorted, openTabsOf(fileName)));
  // The order of the dates chosen on one tab starts the others (owner, 30 Dec 2026).
  const [dateOrder, setDateOrder] = useState<DateOrder>();
  const progress = progressOf(f);
  const bodyId = useId();
  const card = useRef<HTMLElement>(null);

  const canFold = progress.allIn || !current;
  const open = !canFold || f.fileOpen;
  useEffect(() => {
    if (!current) act({ do: 'file', open: false });
  }, [current]);

  useEffect(() => {
    localStore.setItem(OPEN_TABS_KEY, JSON.stringify({ file: fileName, open: f.open }));
  }, [fileName, f.open]);

  const { settled } = progress;
  const working = f.started && !settled;
  useEffect(() => {
    if (current) onProgress({ working, settled });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it changes
  }, [current, working, settled]);

  // The keyboard and the view follow to the next tab, unless the person is busy somewhere else.
  const moved = f.moved;
  useEffect(() => {
    if (!moved) return;
    const focused = document.activeElement;
    const from = card.current?.querySelector(`[data-tab="${CSS.escape(moved.from)}"]`);
    if (focused && focused !== document.body && !from?.contains(focused) && !focused.hasAttribute('data-start')) return;
    const next = moved.to === null ? '[data-file-line]' : `[data-tab="${CSS.escape(moved.to)}"] [data-tab-line]`;
    card.current?.querySelector<HTMLElement>(next)?.focus();
  }, [moved]);

  // Rows filled in under Still to do stop being counted here too.
  const waitingRows = useQuery({
    queryKey: queryKeys.importWaitingRows(tenantId),
    queryFn: () => FinanceImportService.listWaiting(tenantId!),
    enabled: !!tenantId,
  });
  const waitingIn = (state: TabState | undefined) =>
    state?.status === 'done' && state.batchId ? (waitingRows.data ?? []).filter((r) => r.batch_id === state.batchId).length : 0;

  const title = (
    <>
      <bdi>{fileName}</bdi> · {t('import_page.tabs', { count: f.tabs.length })}
    </>
  );
  const progressText = [
    progress.allIn
      ? t('import_page.all_in', { count: progress.total })
      : f.started
        ? t('import_page.progress', { count: progress.total, done: progress.done })
        : t('import_page.to_import', { count: progress.total }),
    progress.leftOut > 0 && t('import_page.left_out', { count: progress.leftOut }),
  ]
    .filter(Boolean)
    .join(', ');
  const totals = f.tabs.filter((tab) => tab.totals && tab.kind === 'skip').length;

  return (
    <section ref={card} className="overflow-hidden rounded-lg border border-border bg-background" aria-label={fileName}>
      {canFold ? (
        <h2 className="text-base font-semibold">
          <button
            type="button"
            data-file-line
            className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-start focus-visible:outline-2 -outline-offset-2"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => act({ do: 'file', open: !open })}
          >
            <FoldChevron open={open} />
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{title}</span>
            <StatePill tone={progress.allIn ? 'good' : 'neutral'}>
              {progress.allIn ? t('import_page.all_in', { count: progress.total }) : progressText}
            </StatePill>
          </button>
        </h2>
      ) : (
        <h2 className="px-4 pt-4 text-lg font-semibold [overflow-wrap:anywhere]">{title}</h2>
      )}

      <div id={bodyId} hidden={!open}>
        <div className="space-y-2 px-4 pb-4 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <p className="text-sm text-gray-600" role="status">
              {progressText}
            </p>
            <div className="flex gap-5 text-sm">
              <button type="button" className="min-h-8 font-medium text-primary underline underline-offset-2" onClick={() => act({ do: 'all', open: true })}>
                {t('import_page.open_all')}
              </button>
              <button type="button" className="min-h-8 font-medium text-primary underline underline-offset-2" onClick={() => act({ do: 'all', open: false })}>
                {t('import_page.fold_all')}
              </button>
            </div>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-gray-100" aria-hidden>
            <div
              className="h-full rounded-full bg-green-700 transition-[width] motion-reduce:transition-none"
              style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
            />
          </div>
        </div>

        <ul>
          {f.tabs.map((tab) => (
            <TabLine
              key={tab.name}
              tab={tab}
              chosen={chosen}
              open={!!f.open[tab.name]}
              state={stateOf(f, tab)}
              skipped={f.skipped.includes(tab.name)}
              waiting={waitingIn(stateOf(f, tab))}
              onToggle={() => act({ do: 'toggle', tab: tab.name })}
              onKind={(kind) => act({ do: 'kind', tab: tab.name, kind })}
              onState={(kind, state) => act({ do: 'state', tab: tab.name, kind, state })}
              onNext={() => act({ do: 'next', tab: tab.name })}
              dates={{ dateOrder, onDateOrder: setDateOrder, manyTabs: progress.total > 1 }}
            />
          ))}
        </ul>

        {!f.started && (
          <div className="space-y-4 border-t border-border p-4">
            {totals > 0 && (
              <p className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900" role="note">
                {t('import_page.totals_note', { count: totals })}
              </p>
            )}
            <Button type="button" variant="primary" data-start disabled={progress.total === 0} onClick={() => act({ do: 'start' })}>
              {t('import_page.start', { count: progress.total })}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function TabLine({
  tab,
  chosen,
  open,
  state,
  skipped,
  waiting,
  onToggle,
  onKind,
  onState,
  onNext,
  dates,
}: {
  tab: SortedTab;
  chosen: ChosenFile;
  open: boolean;
  state: TabState | undefined;
  skipped: boolean;
  /** Rows of this tab still under Still to do. */
  waiting: number;
  onToggle: () => void;
  onKind: (kind: TabKind) => void;
  onState: (kind: TabKind, state: TabState | null) => void;
  onNext: () => void;
  dates: Pick<ImportPart, 'dateOrder' | 'onDateOrder' | 'manyTabs'>;
}) {
  const { t } = useTranslation();
  const bodyId = useId();
  // Changing what a tab is keeps what was chosen for it as the other kind.
  const [seen, setSeen] = useState<TabKind[]>([]);
  if (open && tab.kind !== 'skip' && !seen.includes(tab.kind)) setSeen([...seen, tab.kind]);

  const kindText = t(`import_page.kind.${tab.kind}`);
  const rowsText = t('finance.import.rows_count', { count: tab.rows });
  // Once a tab is going in or is in, what it holds is settled.
  const canChange = state?.status !== 'importing' && state?.status !== 'done';
  const kindSelect = (
    <select
      className="max-w-full rounded border border-border bg-background px-2 py-1 text-sm"
      aria-label={t('import_page.kind_for', { tab: tab.name })}
      value={tab.kind}
      onChange={(e) => onKind(e.target.value as TabKind)}
    >
      {TAB_KINDS.map((kind) => (
        <option key={kind} value={kind}>
          {t(`import_page.kind.${kind}`)}
        </option>
      ))}
    </select>
  );
  const part = (kind: TabKind) => ({
    ...chosen,
    ...dates,
    tabName: tab.name,
    onState: (next: TabState | null) => onState(kind, next),
    onNext,
  });

  return (
    <li data-tab={tab.name} className={`relative border-t border-border ${open ? 'bg-[var(--tint-primary-05)]' : ''}`}>
      {open && <span aria-hidden className="absolute inset-y-0 start-0 w-1 bg-primary" />}
      <div className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2 sm:min-h-12 sm:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_minmax(0,2fr)_minmax(0,5fr)]">
        <h3 className="min-w-0 text-base font-semibold">
          {/* The button covers its whole line, so pressing anywhere on it works. */}
          <button
            type="button"
            data-tab-line
            className="flex w-full items-center gap-3 text-start after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={onToggle}
          >
            <FoldChevron open={open} />
            <bdi className="min-w-0 [overflow-wrap:anywhere]">{tab.name}</bdi>
          </button>
        </h3>
        <div className="hidden text-sm text-gray-600 sm:block">
          {canChange && !open ? <span className="relative z-10">{kindSelect}</span> : kindText}
        </div>
        <span className="hidden text-sm text-gray-600 sm:block">{rowsText}</span>
        <span className="justify-self-end text-end">
          <TabPill tab={tab} open={open} state={state} skipped={skipped} waiting={waiting} />
        </span>
        <p className="col-span-2 ps-[1.875rem] text-sm text-gray-600 sm:hidden">
          {kindText} · {rowsText}
        </p>
      </div>
      <FoldBody id={bodyId} open={open} className="space-y-3 px-4 pb-4 pt-1 sm:ps-12">
        {tab.kind === 'skip' && <p className="text-sm text-gray-600">{t('import_page.tab_left_out')}</p>}
        {/* On a phone the line only names the kind: it is changed here. */}
        {canChange && <div className={tab.kind === 'skip' ? '' : 'sm:hidden'}>{kindSelect}</div>}
        {seen.map((kind) => (
          <div key={kind} hidden={kind !== tab.kind}>
            {kind === 'clients' ? <ClientImport part={part(kind)} /> : <FinanceImport part={part(kind)} />}
          </div>
        ))}
      </FoldBody>
    </li>
  );
}

/** How the tab stands, at the end of its line. */
function TabPill({
  tab,
  open,
  state,
  skipped,
  waiting,
}: Pick<Parameters<typeof TabLine>[0], 'tab' | 'open' | 'state' | 'skipped' | 'waiting'>) {
  const { t } = useTranslation();
  if (tab.kind === 'skip') return <StatePill tone="plain">{t(tab.totals ? 'import_page.state.totals' : 'import_page.state.left_out')}</StatePill>;
  if (state?.status === 'done') {
    const parts = [
      (state.added > 0 || (state.already === 0 && waiting === 0)) && t('import_page.state.imported', { count: state.added }),
      state.already > 0 && t('import_page.state.already', { count: state.already }),
      waiting > 0 && t('import_page.state.need_detail', { count: waiting }),
      state.notSent > 0 && t('import_page.state.not_sent', { count: state.notSent }),
    ];
    return <StatePill tone={waiting > 0 || state.notSent > 0 ? 'attention' : 'good'}>{parts.filter(Boolean).join(' · ')}</StatePill>;
  }
  if (state?.status === 'importing') return <StatePill tone="now">{t('import_page.state.importing')}</StatePill>;
  if (state?.status === 'stopped') return <StatePill tone="attention">{t('import_page.state.stopped')}</StatePill>;
  if (open) return <StatePill tone="now">{t('import_page.state.open')}</StatePill>;
  return <StatePill tone="neutral">{t(skipped ? 'import_page.state.skipped' : 'import_page.state.not_started')}</StatePill>;
}
