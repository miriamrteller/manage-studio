import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDate, localeFor } from '@shared/format';
import { SAVED_SHEET_KEEP_DAYS, savedSheetDeletesAt } from '@shared/savedSheets';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useTenant } from '@/hooks/useTenant';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';
import { SavedSheetsService, type SavedSheet } from './savedSheetsService';

/** The release that shows saved sheets (packages/shared/src/releases.ts). */
export const SAVED_SHEETS_RELEASE = 'saved_sheets';

interface SavedSheetsListProps {
  /** Which sheets to show (by what they hold). Leave out to show every saved sheet. */
  kinds?: string[];
  /** Import again: the saved file, plus how each of its tabs was matched last time. */
  onImportAgain: (file: File, sheet: SavedSheet) => void;
}

/** True when the sheet was replaced after it was last imported (or never imported). */
function replacedSinceImport(sheet: SavedSheet): boolean {
  if (!sheet.replaced_at) return false;
  return !sheet.last_import_at || sheet.replaced_at > sheet.last_import_at;
}

function StatusLine({ sheet }: { sheet: SavedSheet }) {
  const { t } = useTranslation();
  const r = sheet.last_result;
  if (!r) return <p className="text-sm text-muted-foreground">{t('saved_sheets.status_new')}</p>;
  if (!r.ok) return <p className="text-sm text-[var(--color-warning-text,#92400e)]">{t('saved_sheets.status_stopped')}</p>;
  return (
    <p className="text-sm text-[var(--color-success-text,#166534)]">
      {typeof r.added === 'number' && typeof r.total === 'number'
        ? t('saved_sheets.status_done_count', { added: r.added, total: r.total })
        : t('saved_sheets.status_done')}
    </p>
  );
}

/**
 * "Your saved sheets" (owner, 24 Dec 2026): every spreadsheet uploaded to an import, kept
 * privately for 30 days after it was last used, with Import again, Replace, Download and Delete.
 * Self-contained so any import page can show it.
 */
export function SavedSheetsList({ kinds, onImportAgain }: SavedSheetsListProps) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const isReleased = useIsReleased();
  const queryClient = useQueryClient();
  const locale = localeFor(i18n.language);
  const replaceInput = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<SavedSheet | null>(null);
  const [deleting, setDeleting] = useState<SavedSheet | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = isReleased(SAVED_SHEETS_RELEASE);

  const sheets = useQuery({
    queryKey: queryKeys.savedSheets(tenant?.id),
    queryFn: () => SavedSheetsService.list(tenant!.id),
    enabled: !!tenant?.id && shown,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.savedSheets(tenant?.id) });
  const fail = (e: unknown) => setError(friendlyError(e, t));

  const importAgain = useMutation({
    mutationFn: async (sheet: SavedSheet) => ({ sheet, file: await SavedSheetsService.open(sheet) }),
    onSuccess: ({ sheet, file }) => {
      setError(null);
      onImportAgain(file, sheet);
    },
    onError: () => setError(t('saved_sheets.open_failed')),
  });

  const download = useMutation({
    mutationFn: (sheet: SavedSheet) => SavedSheetsService.open(sheet),
    onSuccess: (file) => {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
    onError: () => setError(t('saved_sheets.open_failed')),
  });

  const replace = useMutation({
    mutationFn: ({ sheet, file }: { sheet: SavedSheet; file: File }) => SavedSheetsService.replace(sheet.id, file),
    onSuccess: () => {
      setError(null);
      setNotice(t('saved_sheets.replaced_done'));
      refresh();
    },
    onError: fail,
  });

  const remove = useMutation({
    mutationFn: (sheet: SavedSheet) => SavedSheetsService.remove(sheet.id),
    onSuccess: () => {
      setDeleting(null);
      setError(null);
      setNotice(t('saved_sheets.deleted_done'));
      refresh();
    },
    onError: fail,
  });

  if (!shown) return null;
  const list = (sheets.data ?? []).filter((s) => !kinds || kinds.includes(s.kind));
  if (list.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="saved-sheets-title">
      <div>
        <h2 id="saved-sheets-title" className="text-lg font-semibold">
          {t('saved_sheets.title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('saved_sheets.keep', { days: SAVED_SHEET_KEEP_DAYS })}</p>
      </div>
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="space-y-2">
        {list.map((sheet) => (
          <li key={sheet.id} className="rounded-lg border border-border p-3" data-testid="saved-sheet">
            <p className="font-semibold" dir="auto">
              <bdi>{sheet.file_name}</bdi>
            </p>
            <p className="text-sm text-muted-foreground">
              {t('saved_sheets.uploaded', { date: formatDate(sheet.uploaded_at, locale) })}
              {' · '}
              {t('saved_sheets.deletes_on', { date: formatDate(savedSheetDeletesAt(sheet.last_used_at), locale) })}
            </p>
            <StatusLine sheet={sheet} />
            {replacedSinceImport(sheet) && (
              <p className="mt-2 rounded-md bg-[var(--color-warning-bg,#fef3c7)] p-2 text-sm">
                {t('saved_sheets.replaced', { date: formatDate(sheet.replaced_at!, locale) })}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="primary"
                isLoading={importAgain.isPending && importAgain.variables?.id === sheet.id}
                onClick={() => importAgain.mutate(sheet)}
              >
                {t('saved_sheets.import_again')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={replace.isPending && replace.variables?.sheet.id === sheet.id}
                onClick={() => {
                  setReplacing(sheet);
                  replaceInput.current?.click();
                }}
              >
                {t('saved_sheets.replace')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => download.mutate(sheet)}>
                {t('saved_sheets.download')}
              </Button>
              <Button size="sm" variant="outline" className="text-destructive" onClick={() => setDeleting(sheet)}>
                {t('saved_sheets.delete')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <input
        ref={replaceInput}
        type="file"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file && replacing) replace.mutate({ sheet: replacing, file });
        }}
      />
      <Modal
        isOpen={!!deleting}
        title={deleting ? t('saved_sheets.delete_title', { name: deleting.file_name }) : ''}
        onClose={() => setDeleting(null)}
        size="sm"
      >
        <p className="text-sm">{t('saved_sheets.delete_body')}</p>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={() => setDeleting(null)}>
            {t('saved_sheets.cancel')}
          </Button>
          <Button variant="destructive" isLoading={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>
            {t('saved_sheets.delete_confirm')}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
