/**
 * Upload log (owner, 24 Dec 2026: "we need a way to track any issue with uploads so we
 * can always find what was wrong and what the bug was").
 *
 * Every upload a studio starts (a spreadsheet on an import page; later receipt photos,
 * payment screenshots, gallery email photos) gets one attempt record: how far it got,
 * how many rows went in or were left out and why, the exact message the studio saw, the
 * technical error, the app version and browser. Only the platform owner can read it
 * (table upload_log, written through log_upload()).
 *
 * Rules:
 * - Never slows down, stops or shows an error on an upload. Every call here is
 *   fire-and-forget and swallows its own errors.
 * - Steps are kept in this browser (localStorage) as they happen and sent when the app
 *   can reach us, so problems that never reached the server (file unreadable, page
 *   closed halfway, network down) still arrive with the next successful call.
 * - Never personal data: no names, emails, phones, amounts, cell contents or file
 *   names. Row numbers with a reason code only; free text is scrubbed.
 */
import { supabase } from '@/lib/supabase';
import { isNetworkError } from '@/lib/networkError';
import type { Json } from '@shared/database.types';
import { scrubPath, scrubText } from '@/lib/monitoring/scrub';
import { localStore } from '@/lib/browserStorage';

export type UploadKind =
  | 'client_sheet'
  | 'money_sheet'
  /** One sheet with clients, money and projects together (the one smart import). */
  | 'mixed_sheet'
  | 'receipt_photo'
  | 'payment_screenshot'
  | 'gallery_email_photo'
  | 'other';

export type UploadOutcome = 'in_progress' | 'done' | 'done_with_rows_left_out' | 'failed' | 'given_up';

export interface UploadStep {
  step: string;
  at: string;
  ok?: boolean;
  /** Counts and reason codes only, never cell contents. */
  note?: string;
}

export interface LeftOutRow {
  /** The row number the studio sees in their sheet. */
  row: number;
  /** A short reason code, e.g. "already_a_client", "no_name". */
  reason: string;
}

export interface UploadEntry {
  id: string;
  kind: UploadKind;
  outcome: UploadOutcome;
  started_at: string;
  updated_at: string;
  last_step?: string;
  file_type?: string;
  file_size_kb?: number;
  rows_total?: number;
  rows_saved?: number;
  rows_left_out?: number;
  left_out: LeftOutRow[];
  shown_message?: string;
  error_message?: string;
  error_code?: string;
  steps: UploadStep[];
  app_version?: string;
  browser?: string;
  route?: string;
  saved_sheet_id?: string;
  batch_id?: string;
  /** Local only: true once the server has the latest version. */
  sent?: boolean;
}

export const UPLOAD_LOG_STORAGE_KEY = 'os_upload_log';
/** An attempt with no news for this long is recorded as given up. */
export const GIVEN_UP_AFTER_MS = 30 * 60_000;
const MAX_KEPT = 30;
const MAX_STEPS = 100;
const MAX_LEFT_OUT = 200;
const FINAL: UploadOutcome[] = ['done', 'done_with_rows_left_out', 'failed', 'given_up'];

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function readAll(): UploadEntry[] {
  return safe(() => {
    const raw = localStore.getItem(UPLOAD_LOG_STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as UploadEntry[]) : [];
  }, []);
}

function writeAll(list: UploadEntry[]): void {
  safe(() => {
    // Keep unsent ones first, newest first, so a full store never drops a problem.
    const kept = [...list]
      .sort((a, b) => Number(!!a.sent) - Number(!!b.sent) || b.updated_at.localeCompare(a.updated_at))
      .slice(0, MAX_KEPT);
    localStore.setItem(UPLOAD_LOG_STORAGE_KEY, JSON.stringify(kept));
  }, undefined);
}

function update(id: string, change: (e: UploadEntry) => void): void {
  const list = readAll();
  const entry = list.find((e) => e.id === id);
  if (!entry) return;
  change(entry);
  entry.updated_at = new Date().toISOString();
  entry.sent = false;
  if (entry.steps.length > MAX_STEPS) entry.steps = entry.steps.slice(-MAX_STEPS);
  writeAll(list);
  scheduleFlush();
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Older browsers: RFC 4122 v4 from Math.random (not secret, only an id).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** File extension only (never the name, which can be a person's). */
export function fileTypeOf(file: { name?: string; type?: string } | undefined): string | undefined {
  if (!file) return undefined;
  const ext = /\.([A-Za-z0-9]{1,10})$/.exec(file.name ?? '')?.[1];
  return (ext ?? file.type?.split('/').pop() ?? '').toLowerCase().slice(0, 20) || undefined;
}

/** Technical message + code of any error, scrubbed of personal data. */
export function describeError(error: unknown): { message: string; code?: string } {
  const message =
    error instanceof Error
      ? `${error.name !== 'Error' ? `${error.name}: ` : ''}${error.message}`
      : typeof error === 'string'
        ? error
        : error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
          ? (error as { message: string }).message
          : 'Non-error value thrown';
  const rawCode =
    error && typeof error === 'object' ? ((error as { code?: unknown }).code as unknown) : undefined;
  return {
    message: scrubText(message).slice(0, 500),
    code: typeof rawCode === 'string' || typeof rawCode === 'number' ? String(rawCode).slice(0, 40) : undefined,
  };
}

export interface UploadAttempt {
  readonly id: string;
  /** One step done (or failed, ok=false). Note: counts and reason codes only. */
  step(step: string, note?: string, ok?: boolean): void;
  /** Numbers and links learnt along the way. */
  set(values: Partial<Pick<UploadEntry, 'rows_total' | 'rows_saved' | 'rows_left_out' | 'saved_sheet_id' | 'batch_id'>>): void;
  /** Rows that will not be saved, with the reason for each. */
  leftOut(rows: LeftOutRow[]): void;
  /** The upload stopped: what the studio saw and the technical error. */
  fail(step: string, error: unknown, shownMessage?: string): void;
  /** The upload finished. */
  finish(values?: { rows_saved?: number; rows_left_out?: number; batch_id?: string }): void;
}

/** A fresh attempt that records nothing (used when recording itself is not possible). */
const NOOP: UploadAttempt = {
  id: '',
  step: () => undefined,
  set: () => undefined,
  leftOut: () => undefined,
  fail: () => undefined,
  finish: () => undefined,
};

function appVersion(): string | undefined {
  return safe(() => ((import.meta.env.VITE_RELEASE as string | undefined) || import.meta.env.MODE || '').slice(0, 60), undefined) || undefined;
}

function browser(): string | undefined {
  return safe(() => navigator.userAgent.slice(0, 200), undefined);
}

function route(): string | undefined {
  return safe(() => scrubPath(window.location.pathname).slice(0, 200), undefined);
}

/**
 * Starts recording one upload. Any earlier unfinished attempt of the same kind in this
 * browser is recorded as given up (the studio started again).
 */
export function startUpload(kind: UploadKind, file?: { name?: string; type?: string; size?: number }): UploadAttempt {
  return safe(() => {
    const now = new Date().toISOString();
    const list = readAll();
    for (const e of list) {
      if (e.kind === kind && e.outcome === 'in_progress') {
        e.outcome = 'given_up';
        e.updated_at = now;
        e.sent = false;
      }
    }
    const id = newId();
    list.push({
      id,
      kind,
      outcome: 'in_progress',
      started_at: now,
      updated_at: now,
      file_type: fileTypeOf(file),
      file_size_kb: typeof file?.size === 'number' ? Math.round(file.size / 1024) : undefined,
      left_out: [],
      steps: [{ step: 'file_chosen', at: now, ok: true }],
      app_version: appVersion(),
      browser: browser(),
      route: route(),
    });
    writeAll(list);
    scheduleFlush();
    return attemptFor(id);
  }, NOOP);
}

function attemptFor(id: string): UploadAttempt {
  return {
    id,
    step: (step, note, ok = true) =>
      safe(
        () =>
          update(id, (e) => {
            e.steps.push({ step, at: new Date().toISOString(), ok, note: note ? scrubText(note).slice(0, 300) : undefined });
            e.last_step = step;
          }),
        undefined,
      ),
    set: (values) => safe(() => update(id, (e) => Object.assign(e, values)), undefined),
    leftOut: (rows) =>
      safe(
        () =>
          update(id, (e) => {
            e.left_out = rows.slice(0, MAX_LEFT_OUT).map((r) => ({
              row: Math.max(0, Math.floor(r.row)),
              reason: /^[a-z0-9_]{1,40}$/.test(r.reason) ? r.reason : 'other',
            }));
            e.rows_left_out = rows.length;
          }),
        undefined,
      ),
    fail: (step, error, shownMessage) =>
      safe(
        () =>
          update(id, (e) => {
            const { message, code } = describeError(error);
            e.steps.push({ step, at: new Date().toISOString(), ok: false });
            e.last_step = step;
            e.outcome = 'failed';
            e.error_message = message;
            e.error_code = code;
            if (shownMessage) e.shown_message = scrubText(shownMessage).slice(0, 500);
          }),
        undefined,
      ),
    finish: (values) =>
      safe(
        () =>
          update(id, (e) => {
            if (values) Object.assign(e, values);
            e.steps.push({ step: 'finished', at: new Date().toISOString(), ok: true });
            e.last_step = 'finished';
            e.outcome = (e.rows_left_out ?? 0) > 0 ? 'done_with_rows_left_out' : 'done';
          }),
        undefined,
      ),
  };
}

/** What is sent: the entry without local-only fields. */
export function toPayload(e: UploadEntry): Record<string, unknown> {
  const { sent: _sent, updated_at: _updated, ...rest } = e;
  return rest;
}

/** The record without step notes or row lists: for when the full one can't get through. */
export function toShortPayload(e: UploadEntry): Record<string, unknown> {
  const full = toPayload(e);
  return {
    ...full,
    steps: e.steps.map(({ step, at, ok }) => ({ step, at, ok })),
    left_out: [],
    shown_message: undefined,
    error_message: undefined,
  };
}

let flushing: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushUploadLog();
  }, 1500);
}

/**
 * Sends every attempt the server doesn't have yet. Attempts left unfinished for 30
 * minutes are sent as given up. Finished ones are removed once the server has them.
 */
export function flushUploadLog(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      const now = Date.now();
      const list = readAll();
      for (const e of list) {
        if (e.outcome === 'in_progress' && now - Date.parse(e.updated_at) > GIVEN_UP_AFTER_MS) {
          e.outcome = 'given_up';
          e.sent = false;
        }
      }
      writeAll(list);
      for (const e of list.filter((x) => !x.sent)) {
        let { data, error } = await supabase.rpc('log_upload', {
          p_attempt_id: e.id,
          p_entry: toPayload(e) as unknown as Json,
        });
        if (error && isNetworkError(error)) {
          // The same network filter that stopped an upload can stop its full record. The short
          // record (outcome, step, counts, error code) is small and plain, so it still reaches us.
          ({ data, error } = await supabase.rpc('log_upload', {
            p_attempt_id: e.id,
            p_entry: toShortPayload(e) as unknown as Json,
          }));
        }
        if (error || data !== true) {
          // Not signed in, offline or refused: keep it for next time, stop for now.
          if (error) break;
          continue;
        }
        const latest = readAll();
        const stored = latest.find((x) => x.id === e.id);
        // Only mark sent if nothing changed while it was on its way.
        if (stored && stored.updated_at === e.updated_at) {
          if (FINAL.includes(stored.outcome)) latest.splice(latest.indexOf(stored), 1);
          else stored.sent = true;
          writeAll(latest);
        }
      }
    } catch {
      // Never surfaces: try again with the next upload.
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** Sends anything left over from an earlier visit (e.g. a page closed mid-upload). */
export function flushUploadLogSoon(): void {
  safe(() => {
    if (readAll().some((e) => !e.sent || e.outcome === 'in_progress')) scheduleFlush();
  }, undefined);
}

/** For tests. */
export function __resetUploadLogForTests(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  flushing = null;
}
