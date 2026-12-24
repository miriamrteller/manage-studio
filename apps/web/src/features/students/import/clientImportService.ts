import { supabase } from '@/lib/supabase';
import type { Json } from '@shared/database.types';
import type { ImportClient } from './clientImportRows';
import type { ShootLink } from './galleryLinks';
import { isNetworkError } from '@/lib/networkError';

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
  /** Each row's shoot, new or already there (for linking SmugMug galleries). */
  shoot_links?: ShootLink[];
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
}

/** Clients per save call. Small enough that one dropped connection loses little. */
export const CLIENT_IMPORT_BATCH = 200;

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
    const { data, error } = await supabase.rpc('import_clients', {
      p_file_name: args.fileName,
      p_sheet_name: args.sheetName ?? '',
      p_mapping: args.mapping as Json,
      p_clients: payload(args.clients) as unknown as Json,
    });
    if (error) throw error;
    return data as unknown as ClientImportResult;
  },

  /**
   * The whole sheet in batches. A batch whose connection drops is checked again (who is already
   * here) and sent once more; if it still fails, ClientImportStoppedError says how far it got.
   */
  async importInBatches(
    args: { fileName: string; sheetName: string | null; mapping: Record<string, string>; clients: ImportClient[] },
    onProgress?: (done: number, total: number) => void,
    /** Upload log: one step per batch (counts and row numbers only). */
    onStep?: (step: string, note: string, ok: boolean) => void,
  ): Promise<ClientImportResult> {
    let total: ClientImportResult | null = null;
    for (let start = 0; start < args.clients.length; start += CLIENT_IMPORT_BATCH) {
      let batch = args.clients.slice(start, start + CLIENT_IMPORT_BATCH);
      const step = `batch_${start / CLIENT_IMPORT_BATCH + 1}`;
      const firstRow = batch[0]?.rowNumbers[0] ?? null;
      let res: ClientImportResult | null = null;
      try {
        res = await this.importClients({ ...args, clients: batch });
      } catch (first) {
        if (!isNetworkError(first)) {
          onStep?.(step, `clients: ${batch.length}; from row: ${firstRow ?? '?'}; stopped`, false);
          throw new ClientImportStoppedError(start, firstRow, first, total);
        }
        onStep?.(step, `clients: ${batch.length}; from row: ${firstRow ?? '?'}; connection dropped, retrying`, false);
        try {
          batch = withKnownClients(batch, await this.matches(batch));
          res = await this.importClients({ ...args, clients: batch });
        } catch (second) {
          onStep?.(`${step}_retry`, `clients: ${batch.length}; from row: ${firstRow ?? '?'}; stopped`, false);
          throw new ClientImportStoppedError(start, firstRow, second, total);
        }
        onStep?.(`${step}_retry`, `saved: ${res.clients}; already here: ${res.skipped}`, true);
      }
      onStep?.(step, `clients: ${batch.length}; saved: ${res.clients}; already here: ${res.skipped}`, true);
      total = addBatchResult(total, res, start);
      onProgress?.(Math.min(start + CLIENT_IMPORT_BATCH, args.clients.length), args.clients.length);
    }
    return total ?? { batch_id: '', clients: 0, students: 0, skipped: 0, shoots: 0, emails_added: 0, shoot_links: [] };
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
      .select('id, file_name, sheet_name, clients_count, students_count, skipped_count, shoots_count, created_at')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return (data ?? []) as ClientImportBatch[];
  },
};
