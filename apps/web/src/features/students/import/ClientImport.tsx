import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FEATURES } from '@shared/index';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { cellText, findHeaderRow, headerNames } from '@/features/finance-admin/import/importRows';
import { readSpreadsheet, SpreadsheetError, type SheetData } from '@/features/finance-admin/import/readSpreadsheet';
import {
  buildClients,
  clientFieldKeys,
  guessClientColumns,
  hasAmbiguousDates,
  newSourceNames,
  type ClientColumn,
  type ClientFieldKey,
} from './clientImportRows';
import { takeClientImportFile } from './clientImportHandoff';
import type { ImportPart } from '@/features/import/importPart';
import { importPath } from '@/lib/importPath';
import {
  ClientImportService,
  ClientImportStoppedError,
  knownNamePairs,
  type ClientImportResult,
  type ClientMatch,
} from './clientImportService';
import { SmugMugService } from '@/features/settings/services/smugmugService';
import { planGalleryLinks, previewGalleries, type GalleryLinkPlan } from './galleryLinks';
import { friendlyError } from '@/lib/userError';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { UndoClientImport } from './UndoClientImport';
import { useClientSources } from '@/features/client-sources/useClientSources';
import { LEAD_CHANNELS, type LeadChannel } from '@shared/leadChannels';
import { channelForName } from '@shared/clientSources';
import { startUpload, type LeftOutRow, type UploadAttempt } from '@/lib/uploadLog';
import { SavedSheetsList } from '@/features/saved-sheets/SavedSheetsList';
import { SavedSheetUploadNote } from '@/features/saved-sheets/SavedSheetUploadNote';
import { applySavedMapping, mappingOf, useImportSheet } from '@/features/saved-sheets/useImportSheet';
import type { SavedSheet } from '@/features/saved-sheets/savedSheetsService';

import { queryKeys } from '@/lib/queryKeys';
import { localStore } from '@/lib/browserStorage';
/** Same key as the shoot page's "already watermarked" tick (JobPhotoShopSource). */
const IN_PHOTOS_KEY = 'os_photo_shop_watermark_in_photos';

interface GalleryLinkResult {
  linked: number;
  failed: number;
  plan: GalleryLinkPlan;
}

interface LoadedFile {
  file: File;
  sheets: SheetData[];
}

/** Rows the sheet can't add (no name, or a repeat of an earlier row); other problems still go in. */
function rowsNotImported(built: { problems: { rowNumber: number; code: string }[] }): LeftOutRow[] {
  return built.problems
    .filter((p) => p.code === 'no_name' || p.code === 'repeat')
    .map((p) => ({ row: p.rowNumber, reason: p.code }));
}

/**
 * Import a studio's clients (and, at family studios, their students) from a spreadsheet. On its
 * own page it does everything; the Import page shows one tab at a time ('tab') and past imports
 * once ('extras').
 */
export function ClientImport({ part = { mode: 'page' } }: { part?: ImportPart } = {}) {
  const page = part.mode === 'page';
  const onePage = useIsReleased()('magic_import');
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const { labels, profile } = useEntityLabels();
  // Photographers never have families; other studios do when family accounts are on.
  // The Families tick decides, never the skin (audit N2).
  const families = profile.familyAccounts;
  // Past shoots (owner, 17 Nov 2026): a "Shoot" column gives each client a shoot marked Shot.
  // Follows the feature set, like the Shoots page.
  const { hasFeature } = useHasFeature();
  const projects = hasFeature(FEATURES.billing.quotes);
  // SmugMug gallery column (owner, 18 Nov 2026): links each imported shoot to its gallery.
  const photoShop = projects && hasFeature(FEATURES.billing.photoShop);
  const smugmugStatus = useQuery({
    queryKey: queryKeys.smugmugStatus(),
    queryFn: () => SmugMugService.getStatus(),
    enabled: photoShop,
  });
  const smugmugConnected = smugmugStatus.data?.connected === true;
  // "Came from" and "Who sent them" columns (owner, 24 Dec 2026).
  const cameFrom = useIsReleased()('came_from');
  const { rows: sourceRows } = useClientSources();
  // Columns OpalSwift has no place for are kept under the sheet's own names (owner, 24 Dec 2026).
  const ownColumns = useIsReleased()('own_columns');
  // Undo a client import (owner, 24 Dec 2026).
  const undoOn = useIsReleased()('client_import_undo');
  const fieldKeys = clientFieldKeys(families, projects, photoShop, cameFrom, ownColumns);
  // A sheet's "Instagram" or "המלצה" is our ready-made channel, in any of the app's languages.
  const channelFor = useMemo(() => {
    const labels: Partial<Record<LeadChannel, string[]>> = {};
    for (const lng of Object.keys(i18n.store?.data ?? {})) {
      const fixed = i18n.getFixedT(lng);
      for (const c of LEAD_CHANNELS) (labels[c] ??= []).push(fixed(`pages.crm.leads.channel_${c}`));
    }
    return (name: string) => channelForName(name, labels);
  }, [i18n]);

  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [columns, setColumns] = useState<ClientColumn[]>([]);
  const [dayFirst, setDayFirst] = useState(true);
  // Same-name matches are left out unless the studio says otherwise (index → add anyway).
  const [result, setResult] = useState<ClientImportResult | null>(null);
  const [saveProgress, setSaveProgress] = useState<{ done: number; total: number } | null>(null);
  const [galleryResult, setGalleryResult] = useState<GalleryLinkResult | null>(null);
  const [galleryProgress, setGalleryProgress] = useState<{ done: number; total: number } | null>(null);
  // Upload log: one record per sheet chosen (never shown, never blocks).
  const attemptRef = useRef<UploadAttempt | null>(null);
  // Saved sheets (owner, 24 Dec 2026): every chosen file is kept for Import again.
  const importSheet = useImportSheet('clients');

  const batchesQuery = useQuery({
    queryKey: queryKeys.clientImportBatches(tenant?.id),
    queryFn: () => ClientImportService.listBatches(tenant!.id),
    enabled: !!tenant?.id,
  });

  const sheet = loaded?.sheets[sheetIndex] ?? null;
  const headerRow = sheet ? findHeaderRow(sheet.rows) : 0;
  const example = useMemo(() => (sheet ? exampleRow(sheet.rows, headerRow) : []), [sheet, headerRow]);

  const chooseSheet = (data: LoadedFile, index: number) => {
    const rows = data.sheets[index]?.rows ?? [];
    const hRow = findHeaderRow(rows);
    const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
    setSheetIndex(index);
    const guessed = guessClientColumns(
      headerNames(rows[hRow] ?? [], width),
      families,
      projects,
      photoShop,
      cameFrom,
      ownColumns,
    );
    setColumns(applySavedMapping(guessed, importSheet.savedColumns(data.sheets[index]?.name ?? ''), fieldKeys));
    setGalleryResult(null);
    setDayFirst(true);
    setResult(null);
  };

  const handleFile = async (file: File | undefined, tabName?: string, saved?: SavedSheet) => {
    setReadError(null);
    setResult(null);
    if (!file) return;
    const attempt = startUpload('client_sheet', file);
    attemptRef.current = attempt;
    // Kept before it is read, so a sheet that can't be read yet is kept too.
    importSheet.fileChosen(file, attempt, saved);
    try {
      const sheets = (await readSpreadsheet(file)).filter((s) => s.rows.some((r) => r.some((c) => cellText(c) !== '')));
      if (sheets.length === 0) {
        attempt.fail('file_read', 'empty_file', t('clients_import.error_empty'));
        setReadError(t('clients_import.error_empty'));
        setLoaded(null);
        return;
      }
      attempt.step('file_read', `tabs: ${sheets.length}`);
      const data = { file, sheets };
      setLoaded(data);
      chooseSheet(data, Math.max(0, sheets.findIndex((s) => s.name === tabName)));
    } catch (err) {
      const code = err instanceof SpreadsheetError ? err.code : 'unreadable';
      attempt.fail('file_read', err, t(`finance.import.error_${code}`));
      setReadError(t(`finance.import.error_${code}`));
      setLoaded(null);
    }
  };

  // A client list first dropped on Finance > Import comes straight on here (24 Dec 2026).
  // The Import page hands over its file and the tab to show.
  useEffect(() => {
    if (part.mode === 'tab') {
      void handleFile(part.file, part.tabName);
      return;
    }
    if (part.mode !== 'page') return;
    const handed = takeClientImportFile();
    if (handed) void handleFile(handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const dateCols = columns.filter((c) => c.field === 'student_dob' || c.field === 'shoot_date').map((c) => c.index);
  const showDateOrder = !!sheet && dateCols.some((col) => hasAmbiguousDates(sheet.rows, headerRow, col));
  const hasName = columns.some((c) => c.field === 'name' || c.field === 'first_name' || c.field === 'last_name');

  const built = useMemo(() => {
    if (!sheet || !hasName) return null;
    return buildClients(sheet.rows, headerRow, {
      columns,
      families,
      dayFirst,
      familyName: (name) => t('clients_import.family_name', { name }),
      projects,
      defaultShootName: t('clients_import.default_shoot_name'),
      channelFor,
    });
  }, [sheet, headerRow, columns, families, dayFirst, hasName, projects, t, channelFor]);

  // Upload log: how the columns were matched and which rows can't go in (counts and codes only).
  useEffect(() => {
    const attempt = attemptRef.current;
    if (!attempt || !sheet) return;
    const dataRows = sheet.rows.slice(headerRow + 1).filter((r) => r.some((c) => cellText(c) !== '')).length;
    const fields = columns.filter((c) => c.field !== 'skip').map((c) => c.field);
    attempt.set({ rows_total: dataRows });
    if (!built) {
      attempt.step('columns_matched', `no name column; fields: ${fields.join(',') || 'none'}`, false);
      return;
    }
    attempt.step(
      'columns_matched',
      `fields: ${fields.join(',')}; clients: ${built.clients.length}; problems: ${built.problems.length}`,
    );
    attempt.leftOut(rowsNotImported(built));
  }, [built, sheet, headerRow, columns]);

  // The duplicate check: which rows are already clients.
  const matchesQuery = useQuery({
    queryKey: queryKeys.clientImportMatches(tenant?.id, built?.clients.map((c) => [c.name, c.email, c.phone])),
    queryFn: () => ClientImportService.matches(built!.clients),
    enabled: !!tenant?.id && !!built && built.clients.length > 0 && !result,
    staleTime: 60_000,
  });

  useEffect(() => {
    const attempt = attemptRef.current;
    if (!attempt) return;
    if (matchesQuery.error) {
      attempt.fail(
        'check',
        matchesQuery.error,
        t('clients_import.check_failed', { message: friendlyError(matchesQuery.error, t) }),
      );
    } else if (matchesQuery.data) {
      attempt.step('check', `already clients: ${matchesQuery.data.length}`);
    }
  }, [matchesQuery.error, matchesQuery.data, t]);

  const matches = useMemo(() => {
    const byIndex = new Map<number, ClientMatch>();
    for (const m of matchesQuery.data ?? []) byIndex.set(m.index, m);
    return byIndex;
  }, [matchesQuery.data]);

  // New clients, plus clients already here who have a past shoot to add or an email
  // (sent with their person_id, so they are not added twice; the database saves the
  // email only for a client who has none). A row with the same name as a client is that
  // client: nothing to tick or answer (owner, 22 Nov 2026: "don't ask her any questions").
  const toImport = useMemo(() => {
    if (!built) return [];
    return built.clients.flatMap((c, i) => {
      const m = matches.get(i);
      if (!m) return [c];
      // Also "came from" or "who sent them": the database only fills them where the client's are empty.
      return c.shoots?.length || c.email || c.came_from || c.came_from_channel || c.referred_by
        ? [{ ...c, person_id: m.person_id }]
        : [];
    });
  }, [built, matches]);
  const newClients = toImport.filter((c) => !c.person_id);
  const studentsToImport = newClients.reduce((n, c) => n + (c.students?.length ?? 0), 0);
  const shootsToImport = toImport.reduce((n, c) => n + (c.shoots?.length ?? 0), 0);
  const alreadyClients = [...matches.values()];
  const cameFromRows = toImport.filter((c) => c.came_from || c.came_from_channel || c.referred_by).length;
  const newNames = useMemo(
    () => newSourceNames(toImport, sourceRows.flatMap((r) => (r.name ? [r.name] : []))),
    [toImport, sourceRows],
  );

  // The studio's SmugMug galleries, read once when the sheet has a gallery column.
  const hasGalleryColumn = photoShop && columns.some((c) => c.field === 'shoot_gallery');
  const galleriesQuery = useQuery({
    queryKey: queryKeys.smugmugAlbums('import'),
    queryFn: async () => (await SmugMugService.listAlbums('')).albums,
    enabled: hasGalleryColumn && smugmugConnected && !result,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const galleryPreview = useMemo(
    () => (galleriesQuery.data ? previewGalleries(toImport, galleriesQuery.data) : null),
    [galleriesQuery.data, toImport],
  );
  const galleriesOnSheet = toImport.some((c) => c.shoots?.some((sh) => sh.gallery));

  /** After import: link each shoot to its gallery with the shoot page's "Check gallery". */
  const linkGalleries = async (sent: typeof toImport, res: ClientImportResult) => {
    const galleries = galleriesQuery.data;
    if (!galleries || !res.shoot_links?.length) return;
    const plan = planGalleryLinks(sent, res.shoot_links, galleries);
    if (plan.link.length === 0 && plan.alreadyLinked === 0 && plan.notFound.length === 0) return;
    const inPhotos = localStore.getItem(IN_PHOTOS_KEY) === '1';
    let linked = 0;
    let failed = 0;
    setGalleryProgress({ done: 0, total: plan.link.length });
    // One at a time: SmugMug is read once per gallery, like choosing it on the shoot page.
    for (const item of plan.link) {
      try {
        await SmugMugService.checkGallery(item.engagementId, item.albumKey, inPhotos);
        linked++;
      } catch {
        failed++;
      }
      setGalleryProgress({ done: linked + failed, total: plan.link.length });
    }
    setGalleryProgress(null);
    attemptRef.current?.step(
      'galleries_linked',
      `linked: ${linked}; failed: ${failed}; not found: ${plan.notFound.length}`,
      failed === 0,
    );
    setGalleryResult({ linked, failed, plan });
    void queryClient.invalidateQueries({ queryKey: queryKeys.photoShop() });
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      const sent = toImport;
      attemptRef.current?.step('save', `sending: ${sent.length}`);
      setSaveProgress({ done: 0, total: sent.length });
      try {
        const res = await ClientImportService.importInBatches(
          {
            fileName: loaded!.file.name,
            sheetName: loaded!.sheets.length > 1 ? sheet!.name : null,
            mapping: Object.fromEntries(columns.map((c) => [c.header, c.field])),
            clients: sent,
          },
          (done, total) => setSaveProgress({ done, total }),
          (step, note, ok) => attemptRef.current?.step(step, note, ok),
        );
        // Fuller names from the sheet help link old payments. Extra only: never stops the import.
        await ClientImportService.rememberNames(knownNamePairs(built!.clients, matchesQuery.data ?? [])).catch(
          () => 0,
        );
        return { res, sent };
      } finally {
        setSaveProgress(null);
      }
    },
    onError: (err) => {
      // The exact words the studio sees below, and the real cause behind a stop.
      if (err instanceof ClientImportStoppedError) {
        const shown =
          (err.saved > 0
            ? t('clients_import.stopped_part', { count: err.saved, row: err.firstRowNotSaved ?? '' })
            : t('clients_import.stopped_none')) + ` ${friendlyError(err.cause, t)}`;
        attemptRef.current?.set({ rows_saved: err.partial?.clients ?? 0, batch_id: err.partial?.batch_id || undefined });
        if (err.notSentRows.length) attemptRef.current?.leftOut(err.notSentRows.map((row) => ({ row, reason: 'not_sent' })));
        attemptRef.current?.fail('save', err.cause, shown);
      } else {
        attemptRef.current?.fail('save', err, t('finance.import.error_import', { message: friendlyError(err, t) }));
      }
      if (sheet) {
        const partial = err instanceof ClientImportStoppedError ? err.partial?.batch_id : undefined;
        importSheet.recordImport({
          tab: sheet.name,
          columns: mappingOf(columns),
          ok: false,
          batch: partial ? { kind: 'clients', batch_id: partial } : undefined,
        });
      }
      // Whatever went in before the stop is saved: show the lists again with it.
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientImportMatches() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.people() });
    },
    onSuccess: ({ res, sent }) => {
      const attempt = attemptRef.current;
      if (attempt && built) {
        const leftOut: LeftOutRow[] = [
          ...rowsNotImported(built),
          ...alreadyClients
            .filter((m) => !sent.some((c) => c.person_id === m.person_id))
            .flatMap((m) => (built.clients[m.index]?.rowNumbers ?? []).map((row) => ({ row, reason: 'already_a_client' }))),
        ];
        for (const row of res.notSentRows ?? []) leftOut.push({ row, reason: 'not_sent' });
        attempt.leftOut(leftOut);
        attempt.finish({ rows_saved: res.clients, batch_id: res.batch_id });
      }
      if (sheet) {
        importSheet.recordImport({
          tab: sheet.name,
          columns: mappingOf(columns),
          ok: true,
          added: res.clients,
          total: built?.clients.length,
          batch: res.batch_id ? { kind: 'clients', batch_id: res.batch_id } : undefined,
        });
      }
      setResult(res);
      if (hasGalleryColumn && smugmugConnected) void linkGalleries(sent, res);
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientImportBatches(tenant?.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.people() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.students() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.families() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobs() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.jobPackages() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientSources() });
      // New clients can be the likely match for imported payments.
      void queryClient.invalidateQueries({ queryKey: queryKeys.importMatches() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientCameFrom() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientsSentBy() });
      // The old payments' client list (names, emails, phones for "Is this…?" and the picker).
      void queryClient.invalidateQueries({ queryKey: queryKeys.importedIncomeClients() });
    },
  });

  const setField = (index: number, field: ClientFieldKey) => {
    setColumns((prev) =>
      prev.map((c) => {
        if (c.index === index) return { ...c, field };
        // Each field comes from one column: the old column is left out instead.
        if (field !== 'skip' && c.field === field) return { ...c, field: 'skip' };
        return c;
      }),
    );
  };

  const rowsLabel = (rowNumbers: number[]) => t('clients_import.rows_label', { rows: rowNumbers.join(', ') });

  return (
    <div className={page ? 'space-y-8 p-4' : 'space-y-8'}>
      {page && (
      <>
      <section className="space-y-2">
        <Link to="/admin/people" className="text-sm font-medium text-primary underline">
          {t('clients_import.back', { noun: labels.contact.plural })}
        </Link>
        <h1 className="text-3xl font-bold">{t('clients_import.title')}</h1>
        <p className="text-gray-600">{families ? t('clients_import.intro_families') : t('clients_import.intro')}</p>
        {projects && <p className="text-gray-600">{t('clients_import.shoots_hint')}</p>}
        <p className="text-sm text-gray-600">{t('finance.import.google_sheets_hint')}</p>
        {onePage && (
          <p className="text-sm">
            <Link to={importPath('clients', true)} className="font-medium text-primary underline">
              {t('import_page.use_one_page')}
            </Link>
          </p>
        )}
      </section>

      <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="note">
        <p>{t(ownColumns ? 'clients_import.notice_permission_own' : 'clients_import.notice_permission')}</p>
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
        <SavedSheetUploadNote />
        <SavedSheetsList kinds={['clients', 'mixed']} onImportAgain={(file, saved) => void handleFile(file, undefined, saved)} />
        {readError && (
          <div className="alert-error" role="alert">
            {readError}
          </div>
        )}
        {loaded && loaded.sheets.length > 1 && (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('finance.import.choose_sheet')}</span>
            <select
              className="rounded border px-3 py-2"
              value={sheetIndex}
              onChange={(e) => chooseSheet(loaded, Number(e.target.value))}
            >
              {loaded.sheets.map((s, i) => (
                <option key={s.name + i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>
      </>
      )}
      {part.mode === 'tab' && readError && (
        <div className="alert-error" role="alert">
          {readError}
        </div>
      )}

      {sheet && !result && (
        <>
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">{t('finance.import.columns_title')}</h2>
            <p className="text-sm text-gray-600">
              {t(ownColumns ? 'clients_import.columns_hint_own' : 'clients_import.columns_hint')}
            </p>
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="px-3 py-2 text-start">{t('finance.import.col_sheet_column')}</th>
                    <th className="px-3 py-2 text-start">{t('finance.import.col_example')}</th>
                    <th className="px-3 py-2 text-start">{t('finance.import.col_goes_to')}</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.map((c) => (
                    <tr key={c.index}>
                      <td className="px-3 py-2 font-medium" dir="auto">
                        {c.header}
                      </td>
                      <td className="px-3 py-2 text-gray-600" dir="auto">
                        {exampleValue(example, c.index)}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          className="rounded border px-2 py-1"
                          aria-label={t('finance.import.col_goes_to_for', { column: c.header })}
                          value={c.field}
                          onChange={(e) => setField(c.index, e.target.value as ClientFieldKey)}
                        >
                          {fieldKeys.map((f) => (
                            <option key={f} value={f}>
                              {f === 'own'
                                ? t('clients_import.field.own', { name: c.header.trim() || '…' })
                                : t(`clients_import.field.${f}`)}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!hasName && (
              <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                {t('clients_import.need_name')}
              </p>
            )}
          </section>

          {showDateOrder && (
            <details className="rounded border p-4 text-sm">
              <summary className="cursor-pointer font-medium">{t('finance.import.details_filled')}</summary>
              <label className="mt-3 block">
                <span className="mb-1 block font-medium">{t('finance.import.date_order_label')}</span>
                <select
                  className="rounded border px-2 py-1"
                  value={dayFirst ? 'day' : 'month'}
                  onChange={(e) => setDayFirst(e.target.value === 'day')}
                >
                  <option value="day">{t('finance.import.date_order_day')}</option>
                  <option value="month">{t('finance.import.date_order_month')}</option>
                </select>
              </label>
            </details>
          )}

          {built && (
            <section className="space-y-3">
              <h2 className="text-xl font-semibold">{t('clients_import.check_title')}</h2>
              {matchesQuery.isLoading && <p className="text-sm text-gray-600">{t('clients_import.checking')}</p>}
              {matchesQuery.error && (
                <div className="alert-error" role="alert">
                  {t('clients_import.check_failed', { message: friendlyError(matchesQuery.error, t) })}
                </div>
              )}
              {!matchesQuery.isLoading && !matchesQuery.error && alreadyClients.length === 0 && (
                <p className="text-sm text-gray-600">{t('clients_import.no_duplicates')}</p>
              )}

              {alreadyClients.length > 0 && (
                <details className="rounded border border-blue-200 bg-blue-50 p-3 text-sm">
                  <summary className="cursor-pointer">
                    {shootsToImport > 0
                      ? t('clients_import.already_clients_shoots', { count: alreadyClients.length })
                      : t('clients_import.already_clients', { count: alreadyClients.length })}
                  </summary>
                  <ul className="mt-2 space-y-0.5">
                    {alreadyClients.slice(0, 100).map((m) => (
                      <li key={m.index} dir="auto">
                        {t(`clients_import.match_${m.reason}`, {
                          name: built.clients[m.index]?.name ?? '',
                          existing: m.name,
                        })}{' '}
                        <span className="text-gray-600">({rowsLabel(built.clients[m.index]?.rowNumbers ?? [])})</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <ul className="space-y-1 text-sm">
                <li>{t('clients_import.preview_clients', { count: newClients.length })}</li>
                {families && studentsToImport > 0 && (
                  <li>{t('clients_import.preview_students', { count: studentsToImport })}</li>
                )}
                {shootsToImport > 0 && (
                  <li>{t('clients_import.preview_shoots', { count: shootsToImport })}</li>
                )}
                {cameFromRows > 0 && <li>{t('clients_import.preview_came_from', { count: cameFromRows })}</li>}
                {newNames.length > 0 && (
                  <li dir="auto">
                    {t('clients_import.preview_new_sources', { count: newNames.length, names: newNames.join(', ') })}
                  </li>
                )}
                {galleryPreview && galleryPreview.total > 0 && (
                  <li>
                    {t('clients_import.preview_galleries', {
                      count: galleryPreview.total,
                      found: galleryPreview.found,
                    })}
                  </li>
                )}
              </ul>
              {hasGalleryColumn && galleriesOnSheet && !smugmugConnected && !smugmugStatus.isLoading && (
                <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                  {t('clients_import.galleries_not_connected')}
                </p>
              )}
              {galleriesQuery.isError && (
                <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                  {t('clients_import.galleries_unreadable')}
                </p>
              )}
              {galleryPreview && (galleryPreview.missing.length > 0 || galleryPreview.several.length > 0) && (
                <details className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <summary className="cursor-pointer">
                    {t('clients_import.galleries_missing', {
                      count: galleryPreview.missing.length + galleryPreview.several.length,
                    })}
                  </summary>
                  <ul className="mt-2 space-y-0.5">
                    {galleryPreview.missing.slice(0, 100).map((g) => (
                      <li key={`m-${g}`} dir="auto">{t('clients_import.gallery_not_found', { name: g })}</li>
                    ))}
                    {galleryPreview.several.slice(0, 100).map((g) => (
                      <li key={`s-${g}`} dir="auto">{t('clients_import.gallery_several', { name: g })}</li>
                    ))}
                  </ul>
                </details>
              )}

              {built.problems.length > 0 && (
                <details className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  <summary className="cursor-pointer">
                    {t('clients_import.problems', { count: built.problems.length })}
                  </summary>
                  <ul className="mt-2 space-y-0.5">
                    {built.problems.slice(0, 100).map((p) => (
                      <li key={`${p.rowNumber}-${p.code}`}>
                        {t('finance.import.problem_row', {
                          row: p.rowNumber,
                          reason: t(`clients_import.problem.${p.code}`),
                        })}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {importMutation.error && (
                <div className="alert-error space-y-1" role="alert">
                  {importMutation.error instanceof ClientImportStoppedError ? (
                    <>
                      <p>
                        {importMutation.error.saved > 0
                          ? t('clients_import.stopped_part', {
                              count: importMutation.error.saved,
                              row: importMutation.error.firstRowNotSaved ?? '',
                            })
                          : t('clients_import.stopped_none')}
                      </p>
                      <p className="text-xs" dir="auto">
                        {friendlyError(importMutation.error.cause, t)}
                      </p>
                    </>
                  ) : (
                    t('finance.import.error_import', { message: friendlyError(importMutation.error, t) })
                  )}
                </div>
              )}
              {saveProgress && saveProgress.total > 0 && (
                <p className="text-sm text-gray-600" role="status">
                  {t('clients_import.saving', { done: saveProgress.done, total: saveProgress.total })}
                </p>
              )}
              <Button
                type="button"
                variant="primary"
                disabled={toImport.length === 0 || matchesQuery.isLoading}
                isLoading={importMutation.isPending}
                onClick={() => importMutation.mutate()}
              >
                {newClients.length === 0 && galleryPreview && galleryPreview.found > 0
                  ? t('clients_import.import_button_galleries', { count: galleryPreview.found })
                  : newClients.length === 0 && shootsToImport > 0
                    ? t('clients_import.import_button_shoots', { count: shootsToImport })
                    : newClients.length === 0 && cameFromRows > 0
                      ? t('clients_import.import_button_came_from', { count: cameFromRows })
                      : t('clients_import.import_button', { count: newClients.length })}
              </Button>
            </section>
          )}
        </>
      )}

      {result && (
        <section className="space-y-3 rounded border border-green-200 bg-green-50 p-4" role="status">
          <h2 className="text-xl font-semibold">{t('finance.import.done_title')}</h2>
          <ul className="space-y-1 text-sm">
            <li>{t('clients_import.done_clients', { count: result.clients })}</li>
            {result.students > 0 && <li>{t('clients_import.done_students', { count: result.students })}</li>}
            {(result.shoots ?? 0) > 0 && <li>{t('clients_import.done_shoots', { count: result.shoots })}</li>}
            {(result.came_from ?? 0) > 0 && (
              <li>{t('clients_import.done_came_from', { count: result.came_from })}</li>
            )}
            {(result.referred_by ?? 0) > 0 && (
              <li>{t('clients_import.done_referred_by', { count: result.referred_by })}</li>
            )}
            {(result.own_values ?? 0) > 0 && (
              <li>{t('clients_import.done_own_values', { count: result.own_values })}</li>
            )}
            {(result.own_different ?? 0) > 0 && (
              <li>{t('clients_import.done_own_different', { count: result.own_different })}</li>
            )}
            {(result.emails_added ?? 0) > 0 && (
              <li>{t('clients_import.done_emails', { count: result.emails_added })}</li>
            )}
            {result.skipped > 0 && (
              <li>
                {(result.shoots ?? 0) > 0
                  ? t('clients_import.done_already', { count: result.skipped })
                  : t('clients_import.done_skipped', { count: result.skipped })}
              </li>
            )}
          </ul>
          {(result.notSentRows?.length ?? 0) > 0 && (
            <p className="text-sm" role="status">
              {t('clients_import.not_sent_rows', {
                count: result.notSentRows!.length,
                rows: result.notSentRows!.join(', '),
              })}
            </p>
          )}
          {galleryProgress && (
            <p className="text-sm">
              {t('clients_import.galleries_linking', { done: galleryProgress.done, total: galleryProgress.total })}
            </p>
          )}
          {galleryResult && (
            <ul className="space-y-1 text-sm">
              {galleryResult.linked > 0 && (
                <li>{t('clients_import.done_galleries', { count: galleryResult.linked })}</li>
              )}
              {galleryResult.plan.alreadyLinked > 0 && (
                <li>{t('clients_import.done_galleries_already', { count: galleryResult.plan.alreadyLinked })}</li>
              )}
              {galleryResult.plan.notFound.length > 0 && (
                <li>{t('clients_import.done_galleries_not_found', { count: galleryResult.plan.notFound.length })}</li>
              )}
              {galleryResult.failed > 0 && (
                <li>{t('clients_import.done_galleries_failed', { count: galleryResult.failed })}</li>
              )}
            </ul>
          )}
          <Link to="/admin/people" className="text-sm font-medium text-primary underline">
            {t('clients_import.see_clients', { noun: labels.contact.plural })}
          </Link>
          {part.mode === 'tab' && (
            <div>
              <Button type="button" variant="primary" size="sm" onClick={part.onDone}>
                {t('import_page.next_tab')}
              </Button>
            </div>
          )}
        </section>
      )}

      {part.mode !== 'tab' && (
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">{page ? t('finance.import.history_title') : t('import_page.history_clients')}</h2>
        {batchesQuery.data && batchesQuery.data.length === 0 && (
          <p className="text-sm text-gray-600">{t('finance.import.history_empty')}</p>
        )}
        {batchesQuery.data && batchesQuery.data.length > 0 && (
          <ul className="space-y-2 text-sm">
            {batchesQuery.data.map((b) => (
              <li key={b.id} className="rounded border p-3">
                <p className="font-medium" dir="auto">
                  {b.sheet_name ? `${b.file_name} · ${b.sheet_name}` : b.file_name}
                </p>
                <p className="text-gray-600">
                  {t('clients_import.history_line', {
                    date: new Date(b.created_at).toLocaleDateString(i18n.language),
                    clients: b.clients_count,
                    skipped: b.skipped_count,
                  })}
                  {b.students_count > 0 && ` · ${t('clients_import.done_students', { count: b.students_count })}`}
                  {b.shoots_count > 0 && ` · ${t('clients_import.done_shoots', { count: b.shoots_count })}`}
                </p>
                {undoOn && <UndoClientImport batchId={b.id} undoneAt={b.undone_at} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      )}
    </div>
  );
}

/**
 * The sheet row the "Example" column shows: one real row, so every example belongs to the same
 * person (the first row with the most filled cells). Taking each column's first filled cell put
 * one row's email next to another row's name.
 */
function exampleRow(rows: SheetData['rows'], headerRow: number): SheetData['rows'][number] {
  let best: SheetData['rows'][number] = [];
  let bestFilled = 0;
  for (const row of rows.slice(headerRow + 1)) {
    const filled = row.filter((c) => cellText(c) !== '').length;
    if (filled > bestFilled) {
      best = row;
      bestFilled = filled;
    }
  }
  return best;
}

function exampleValue(row: SheetData['rows'][number], col: number): string {
  const v = cellText(row[col]);
  return v.length > 40 ? `${v.slice(0, 40)}…` : v;
}
