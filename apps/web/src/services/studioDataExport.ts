import { zipSync, strToU8 } from 'fflate';
import { supabase } from '@/lib/supabase';
import { buildCsvContent } from '@/features/finance-admin/lib/financeAdminUtils';

/**
 * "Download your data": the studio's own records as one .zip of spreadsheets (CSV), one per
 * kind of record, read with the admin's own access (each studio sees only its own rows).
 */
export const STUDIO_DATA_TABLES = [
  'people',
  'engagements',
  'offerings',
  'offering_sessions',
  'seasons',
  'payments',
  'quotes',
  'quote_lines',
  'attendance',
  'class_cards',
  'consent_records',
  'leads',
  'shop_products',
  'shop_orders',
  'shop_order_lines',
  'expenses',
] as const;

const PAGE = 1000;

function cellOf(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** Pure: rows of any table as CSV, with every column that appears in any row. */
export function rowsToCsv(rows: Array<Record<string, unknown>>): string {
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  return buildCsvContent(headers, rows.map((r) => headers.map((h) => cellOf(r[h]))));
}

async function readAll(table: string, tenantId: string): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table as never)
      .select('*')
      .eq('tenant_id', tenantId)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as Array<Record<string, unknown>>;
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Builds the .zip in the browser. */
export async function buildStudioDataZip(tenantId: string): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  for (const table of STUDIO_DATA_TABLES) {
    files[`${table}.csv`] = strToU8(rowsToCsv(await readAll(table, tenantId)));
  }
  return zipSync(files);
}

/** Builds the .zip and saves it as `opalswift-<studio>-<day>.zip`. */
export async function downloadStudioData(tenantId: string, studioSlug: string, day: string): Promise<void> {
  const zip = await buildStudioDataZip(tenantId);
  const blob = new Blob([zip as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `opalswift-${studioSlug}-${day}.zip`;
  link.click();
  URL.revokeObjectURL(url);
}
