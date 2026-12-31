/**
 * Minimal in-memory stand-in for the supabase-js query builder, for unit tests
 * of edge-function modules. Supports the chain subset those modules use:
 * from().select()/update()/insert()/delete() + eq/neq/in/is/not/filter/lt/lte/gt/gte/
 * or/order/limit + maybeSingle/single/await.
 */
type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;
/** The statuses idx_notification_log_dunning_key counts: a failed send may be tried again. */
const KEEPS_KEY = new Set<unknown>(['sent', 'delivered', 'read', 'pending']);
type Refusal = { message: string; code: string };

export interface FakeDb {
  tables: Record<string, Row[]>;
  log: Array<{ table: string; op: 'insert' | 'update'; payload: Row }>;
}

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

function jsonPath(row: Row, path: string): unknown {
  // "after_state->>payment_id" → row.after_state.payment_id (as string)
  const [col, key] = path.split('->>');
  const obj = row[col];
  if (!key) return obj;
  if (obj && typeof obj === 'object') {
    const v = (obj as Row)[key];
    return v == null ? null : String(v);
  }
  return null;
}

class Query implements PromiseLike<{ data: unknown; error: Refusal | null }> {
  private filters: Filter[] = [];
  private op: 'select' | 'update' | 'insert' | 'delete' = 'select';
  private payload: Row | Row[] | null = null;
  private limitN: number | null = null;
  private rangeFrom = 0;
  private orders: Array<{ key: string; asc: boolean }> = [];
  private wantSelect = false;
  private wantCount = false;
  private refused: Refusal | null = null;

  constructor(private db: FakeDb, private table: string) {}

  select(cols?: string, opts?: { count?: string; head?: boolean }) {
    void cols;
    this.wantSelect = true;
    if (opts?.count) this.wantCount = true;
    return this;
  }
  update(payload: Row) {
    this.op = 'update';
    this.payload = payload;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  insert(payload: Row | Row[]) {
    this.op = 'insert';
    this.payload = payload;
    return this;
  }
  eq(col: string, v: unknown) {
    this.filters.push((r) => r[col] === v);
    return this;
  }
  /** Case-insensitive match of the whole value (callers escape their wildcards). */
  ilike(col: string, v: string) {
    const want = v.replace(/\\(.)/g, '$1').toLowerCase();
    this.filters.push((r) => String(r[col] ?? '').toLowerCase() === want);
    return this;
  }
  /** A trailing % only ("starts with"). */
  like(col: string, v: string) {
    const start = v.replace(/%$/, '');
    this.filters.push((r) => String(r[col] ?? '').startsWith(start));
    return this;
  }
  neq(col: string, v: unknown) {
    this.filters.push((r) => r[col] !== v);
    return this;
  }
  in(col: string, vs: unknown[]) {
    this.filters.push((r) => vs.includes(r[col]));
    return this;
  }
  contains(col: string, vs: unknown[]) {
    this.filters.push((r) => Array.isArray(r[col]) && vs.every((v) => (r[col] as unknown[]).includes(v)));
    return this;
  }
  is(col: string, v: unknown) {
    this.filters.push((r) => (v === null ? r[col] == null : r[col] === v));
    return this;
  }
  not(col: string, op: string, v: unknown) {
    if (op === 'is' && v === null) this.filters.push((r) => r[col] != null);
    return this;
  }
  filter(path: string, op: string, v: unknown) {
    if (op === 'eq') this.filters.push((r) => jsonPath(r, path) === v);
    return this;
  }
  lt(col: string, v: string | number) {
    this.filters.push((r) => (r[col] as string | number) < v);
    return this;
  }
  lte(col: string, v: string | number) {
    this.filters.push((r) => (r[col] as string | number) <= v);
    return this;
  }
  gt(col: string, v: string | number) {
    this.filters.push((r) => (r[col] as string | number) > v);
    return this;
  }
  gte(col: string, v: string | number) {
    this.filters.push((r) => (r[col] as string | number) >= v);
    return this;
  }
  or() {
    // OR-filters are not modelled; callers pre-filter in tests.
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ key: col, asc: opts?.ascending ?? true });
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  /** Rows from..to, both included, as in the API. */
  range(from: number, to: number) {
    this.rangeFrom = from;
    this.limitN = to - from + 1;
    return this;
  }

  private rows(): Row[] {
    const all = this.db.tables[this.table] ?? (this.db.tables[this.table] = []);
    let out = all.filter((r) => this.filters.every((f) => f(r)));
    if (this.orders.length) {
      out = [...out].sort((a, b) => {
        for (const { key, asc } of this.orders) {
          const av = a[key] as string | number;
          const bv = b[key] as string | number;
          if (av < bv) return asc ? -1 : 1;
          if (av > bv) return asc ? 1 : -1;
        }
        return 0;
      });
    }
    if (this.limitN != null) out = out.slice(this.rangeFrom, this.rangeFrom + this.limitN);
    return out;
  }

  private execute(): Row[] {
    if (this.op === 'select') return this.rows();
    if (this.op === 'update') {
      const targets = this.rows();
      for (const r of targets) Object.assign(r, this.payload as Row);
      this.db.log.push({ table: this.table, op: 'update', payload: this.payload as Row });
      return targets;
    }
    if (this.op === 'delete') {
      const gone = this.rows();
      this.db.tables[this.table] = (this.db.tables[this.table] ?? []).filter((r) => !gone.includes(r));
      return gone;
    }
    const list = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
    if (this.table === 'notification_log' && list.some((p) => this.sentBefore(p))) {
      this.refused = { message: 'duplicate key value violates unique constraint "idx_notification_log_dunning_key"', code: '23505' };
      return [];
    }
    const inserted = list.map((p) => {
      const row: Row = { id: nextId(this.table), ...p };
      (this.db.tables[this.table] ??= []).push(row);
      this.db.log.push({ table: this.table, op: 'insert', payload: row });
      return row;
    });
    return inserted;
  }

  /** The database's once-only rule for sends (idx_notification_log_dunning_key). */
  private sentBefore(p: Row): boolean {
    const key = jsonPath(p, 'variables->>dunning_key');
    return key != null && KEEPS_KEY.has(p.status) && (this.db.tables.notification_log ?? []).some(
      (r) => r.tenant_id === p.tenant_id && r.template_name === p.template_name && KEEPS_KEY.has(r.status) && jsonPath(r, 'variables->>dunning_key') === key,
    );
  }

  async maybeSingle() {
    const rows = this.execute();
    if (this.refused) return { data: null, error: this.refused };
    return { data: rows[0] ?? null, error: null };
  }
  async single() {
    const rows = this.execute();
    if (this.refused) return { data: null, error: this.refused };
    return rows[0]
      ? { data: rows[0], error: null }
      : { data: null, error: { message: `${this.table}: no row`, code: 'PGRST116' } };
  }
  then<TResult1 = { data: unknown; error: Refusal | null }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: Refusal | null; count?: number }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    const rows = this.execute();
    const value = this.refused ? { data: null, error: this.refused } : this.wantCount
      ? { data: null, error: null, count: rows.length }
      : { data: this.wantSelect || this.op === 'select' ? rows : null, error: null };
    return Promise.resolve(value).then(onfulfilled ?? undefined, onrejected ?? undefined);
  }
}

export function makeFakeSupabase(seed: Record<string, Row[]> = {}) {
  const db: FakeDb = { tables: structuredClone(seed), log: [] };
  const client = {
    from: (table: string) => new Query(db, table),
    rpc: async () => ({ data: null, error: null }),
  };
  return { db, client };
}
