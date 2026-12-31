import { onlyDates } from '@/features/import/sheetDates';
import { supabase } from '@/lib/supabase';
import type { Json } from '@shared/database.types';
import type { ImportClient } from './clientImportRows';
import type { ShootLink } from './galleryLinks';
import { didNotReachUs as isNetworkError, isBlockedByNetwork } from '@/lib/networkError';

export type MatchReason = 'email' | 'phone' | 'name';

export interface ClientMatch {
  /** 0-based position in the clients sent. */
  index: number;
  person_id: string;
  name: string;
  reason: MatchReason;
}

export interface ClientImportResult {
  batch_id: string;
  clients: number;
  students: number;
  skipped: number;
  /** Past shoots added (absent before the past-shoots migration). */
  shoots?: number;
  /** Clients already here who had no email and got the sheet's (absent before 19 Nov 2026). */
  emails_added?: number;
  /** Clients given "came from" / "who sent them" (absent before 24 Dec 2026). */
  came_from?: number;
  referred_by?: number;
  /** Own column values kept, and different values waiting for the studio (absent before 27 Dec 2026). */
  own_values?: number;
  own_different?: number;
  /** Each row's shoot, new or already there (for linking SmugMug galleries). */
  shoot_links?: ShootLink[];
  /** Sheet rows the studio's connection would not let through, even one at a time. */
  notSentRows?: number[];
}

export interface ClientImportBatch {
  id: string;
  file_name: string;
  sheet_name: string | null;
  clients_count: number;
  students_count: number;
  skipped_count: number;
  shoots_count: number;
  created_at: string;
  /** When the studio undid it (absent before 27 Dec 2026). */
  undone_at?: string | null;
  /** How its columns were matched, and its dates read (useClientDatesIn.ts). */
  mapping?: Record<string, unknown> | null;
}

/** Clients per save call. Small enough that one dropped connection loses little. */
export const CLIENT_IMPORT_BATCH = 200;
/** Failed sends before the rest of the sheet is left for a later try (keeps requests sensible). */
export const MAX_FAILED_SENDS = 40;

/**
 * The import stopped part way: `saved` clients (sheet order) went in before it, nothing after.
 * Rows already saved are skipped as duplicates when the studio imports the sheet again.
 */
export class ClientImportStoppedError extends Error {
  constructor(
    readonly saved: number,
    readonly firstRowNotSaved: number | null,
    readonly cause: unknown,
    readonly partial: ClientImportResult | null,
    /** Rows already given up on before the stop (their connection would not let them through). */
    readonly notSentRows: number[] = [],
  ) {
    super('client_import_stopped');
    this.name = 'ClientImportStoppedError';
  }
}

/** Pure: adds one batch's result to the total; shoot links move to their place in the whole sheet. */
export function addBatchResult(
  total: ClientImportResult | null,
  res: ClientImportResult,
  offset: number,
): ClientImportResult {
  const links = (res.shoot_links ?? []).map((l) => ({ ...l, client: l.client + offset }));
  if (!total) return { ...res, shoot_links: links };
  return {
    batch_id: res.batch_id,
    clients: total.clients + res.clients,
    students: total.students + res.students,
    skipped: total.skipped + res.skipped,
    shoots: (total.shoots ?? 0) + (res.shoots ?? 0),
    emails_added: (total.emails_added ?? 0) + (res.emails_added ?? 0),
    came_from: (total.came_from ?? 0) + (res.came_from ?? 0),
    referred_by: (total.referred_by ?? 0) + (res.referred_by ?? 0),
    own_values: (total.own_values ?? 0) + (res.own_values ?? 0),
    own_different: (total.own_different ?? 0) + (res.own_different ?? 0),
    shoot_links: [...(total.shoot_links ?? []), ...links],
  };
}

/**
 * Pure: before a retry, clients the database already has (the lost reply may have saved them)
 * get their person_id, so nobody is added twice, with or without an email. One already there
 * with nothing to add is still sent: the database skips it, so the counts stay right.
 */
export function withKnownClients(clients: ImportClient[], matches: ClientMatch[]): ImportClient[] {
  const byIndex = new Map(matches.map((m) => [m.index, m.person_id]));
  return clients.map((c, i) => (byIndex.has(i) && !c.person_id ? { ...c, person_id: byIndex.get(i) } : c));
}

function payload(clients: ImportClient[]) {
  return clients.map(({ rowNumbers: _rows, ...c }) => c);
}

/**
 * Sheet names for clients the sheet matched by email or phone ("Sam Marlow" for a saved
 * "Marlow"): kept as other names the client is known by, so old income with that full name
 * links. The client's own name never changes. Same-name matches add nothing.
 */
export function knownNamePairs(clients: ImportClient[], matches: ClientMatch[]): { person_id: string; name: string }[] {
  return matches.flatMap((m) => {
    const name = clients[m.index]?.name?.trim();
    return (m.reason === 'email' || m.reason === 'phone') && name ? [{ person_id: m.person_id, name }] : [];
  });
}

/** Client spreadsheet import (client_import_matches / import_clients). */
export const ClientImportService = {
  async matches(clients: ImportClient[]): Promise<ClientMatch[]> {
    const { data, error } = await supabase.rpc('client_import_matches', {
      p_clients: clients.map((c) => ({ name: c.name, email: c.email, phone: c.phone })) as unknown as Json,
    });
    if (error) throw error;
    return (data ?? []) as unknown as ClientMatch[];
  },

  async importClients(args: {
    fileName: string;
    sheetName: string | null;
    mapping: Record<string, string>;
    clients: ImportClient[];
  }): Promise<ClientImportResult> {
    // One batch, one transaction. importInBatches retries a dropped one after checking again.
    // Only the rows go, exactly what the duplicate check sends (24 Dec 2026: a studio's internet
    // filter let that check through but answered the save, which also carried the file name, tab
    // name and column headings, with its own page). nameBatches adds those afterwards.
    const { data, error } = await supabase.rpc('import_clients', {
      p_file_name: '',
      p_sheet_name: '',
      p_mapping: {} as Json,
      p_clients: payload(args.clients) as unknown as Json,
    });
    if (error) throw error;
    return data as unknown as ClientImportResult;
  },

  /**
   * Puts the file name, tab name and headings on the saved batches, for the import history.
   * Its own small call after the clients are saved: if it can't get through, nothing is lost
   * and the history says "spreadsheet".
   */
  async nameBatches(
    batchIds: string[],
    args: { fileName: string; sheetName: string | null; mapping: Record<string, string> },
  ): Promise<number> {
    if (!batchIds.length) return 0;
    const name = (fileName: string, sheetName: string, mapping: Record<string, string>) =>
      supabase.rpc('name_client_import_batch', { p_batch_ids: batchIds, p_file_name: fileName, p_sheet_name: sheetName, p_mapping: mapping as Json });
    const { data, error } = await name(args.fileName, args.sheetName ?? '', args.mapping);
    // How the dates were read has to arrive even where the names can't, or a project could be
    // added a second time on the mirrored day.
    const dates = error && onlyDates(args.mapping);
    if (dates) await name('', '', dates);
    if (error) throw error;
    return (data as number | null) ?? 0;
  },

  /**
   * The whole sheet in batches. A batch whose connection drops is checked again (who is already
   * here) and sent once more. If it still can't get through (24 Dec 2026: a studio's network let
   * the small duplicate check through but never the import), it is split in half, again and
   * again down to single rows, so everything that can go is saved. Rows that still can't be sent
   * come back in notSentRows; sending the sheet again later sends only those, as the rest are
   * then clients already. If even the small check fails, the connection is down: it stops, and
   * ClientImportStoppedError says how far it got.
   */
  async importInBatches(
    args: { fileName: string; sheetName: string | null; mapping: Record<string, string>; clients: ImportClient[] },
    onProgress?: (done: number, total: number) => void,
    /** Upload log: one step per batch (counts and row numbers only). */
    onStep?: (step: string, note: string, ok: boolean) => void,
  ): Promise<ClientImportResult> {
    let total: ClientImportResult | null = null;
    const notSent: number[] = [];
    let done = 0;
    let failedSends = 0;
    const batchIds: string[] = [];
    const saved = (res: ClientImportResult, offset: number) => {
      if (res.batch_id) batchIds.push(res.batch_id);
      total = addBatchResult(total, res, offset);
    };
    const firstRowOf = (chunk: ImportClient[]) => chunk[0]?.rowNumbers[0] ?? null;
    const giveUp = (chunk: ImportClient[]) => {
      for (const c of chunk) notSent.push(...(c.rowNumbers.length ? c.rowNumbers : []));
      done += chunk.length;
      onProgress?.(done, args.clients.length);
    };

    const send = async (chunk: ImportClient[], offset: number, step: string, whole = false): Promise<void> => {
      if (failedSends >= MAX_FAILED_SENDS) {
        giveUp(chunk);
        return;
      }
      const firstRow = firstRowOf(chunk);
      let attempt = chunk;
      try {
        const res = await this.importClients({ ...args, clients: attempt });
        onStep?.(step, `clients: ${chunk.length}; saved: ${res.clients}; already here: ${res.skipped}`, true);
        saved(res, offset);
        done += chunk.length;
        onProgress?.(done, args.clients.length);
        return;
      } catch (first) {
        failedSends += 1;
        if (!isNetworkError(first)) {
          onStep?.(step, `clients: ${chunk.length}; from row: ${firstRow ?? '?'}; stopped`, false);
          throw new ClientImportStoppedError(done, firstRow, first, total, notSent);
        }
        const blocked = isBlockedByNetwork(first);
        onStep?.(
          step,
          `clients: ${chunk.length}; from row: ${firstRow ?? '?'}; ${blocked ? 'answered by a page on the way' : 'did not get through'}`,
          false,
        );
      }
      // Is the connection there at all? The small check answers that, and says who is
      // already saved (a lost reply may have saved this chunk).
      try {
        attempt = withKnownClients(chunk, await this.matches(chunk));
      } catch (check) {
        onStep?.(`${step}_check`, `from row: ${firstRow ?? '?'}; no connection`, false);
        throw new ClientImportStoppedError(done, firstRow, check, total, notSent);
      }
      if (failedSends >= MAX_FAILED_SENDS) {
        giveUp(attempt);
        return;
      }
      // A whole batch gets one more try first: most drops are a passing blip.
      if (whole) {
        try {
          const res = await this.importClients({ ...args, clients: attempt });
          onStep?.(`${step}_retry`, `saved: ${res.clients}; already here: ${res.skipped}`, true);
          saved(res, offset);
          done += chunk.length;
          onProgress?.(done, args.clients.length);
          return;
        } catch (again) {
          failedSends += 1;
          if (!isNetworkError(again)) throw new ClientImportStoppedError(done, firstRow, again, total, notSent);
          onStep?.(`${step}_retry`, `clients: ${chunk.length}; did not get through; sending in smaller parts`, false);
        }
      }
      if (chunk.length > 1) {
        const half = Math.ceil(chunk.length / 2);
        await send(attempt.slice(0, half), offset, `${step}a`);
        await send(attempt.slice(half), offset + half, `${step}b`);
        return;
      }
      // One row: one more try, then it is left for later.
      try {
        const res = await this.importClients({ ...args, clients: attempt });
        onStep?.(`${step}_retry`, `saved: ${res.clients}; already here: ${res.skipped}`, true);
        saved(res, offset);
        done += 1;
        onProgress?.(done, args.clients.length);
      } catch (again) {
        failedSends += 1;
        if (!isNetworkError(again)) throw new ClientImportStoppedError(done, firstRow, again, total, notSent);
        onStep?.(`${step}_retry`, `row: ${firstRow ?? '?'}; could not be sent`, false);
        giveUp(chunk);
      }
    };

    // Whatever was saved gets its file name, also when the import stops part way.
    const name = async () => {
      if (!batchIds.length) return;
      await this.nameBatches(batchIds, args).then(
        (n) => onStep?.('file_name', `batches named: ${n}`, true),
        () => onStep?.('file_name', 'not added; the clients are saved', false),
      );
    };
    try {
      for (let start = 0; start < args.clients.length; start += CLIENT_IMPORT_BATCH) {
        await send(args.clients.slice(start, start + CLIENT_IMPORT_BATCH), start, `batch_${start / CLIENT_IMPORT_BATCH + 1}`, true);
      }
    } catch (stopped) {
      await name();
      throw stopped;
    }
    await name();
    const result: ClientImportResult =
      total ?? { batch_id: '', clients: 0, students: 0, skipped: 0, shoots: 0, emails_added: 0, shoot_links: [] };
    return notSent.length ? { ...result, notSentRows: [...new Set(notSent)].sort((x, y) => x - y) } : result;
  },

  /** Saves knownNamePairs (remember_client_names); returns how many new names were kept. */
  async rememberNames(pairs: { person_id: string; name: string }[]): Promise<number> {
    if (pairs.length === 0) return 0;
    const { data, error } = await supabase.rpc('remember_client_names', { p_names: pairs as unknown as Json });
    if (error) throw error;
    return (data as number | null) ?? 0;
  },

  async listBatches(tenantId: string): Promise<ClientImportBatch[]> {
    const { data, error } = await supabase
      .from('client_import_batches')
      .select('id, file_name, sheet_name, clients_count, students_count, skipped_count, shoots_count, created_at, undone_at, mapping')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return (data ?? []) as ClientImportBatch[];
  },
};
