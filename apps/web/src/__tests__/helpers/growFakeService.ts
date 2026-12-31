/**
 * In-memory stand-in for the Supabase service client, just enough for the Grow payment code:
 * filtered select / insert / update on a few tables, plus the RPCs Grow calls. No network.
 */
type Row = Record<string, unknown>;

export interface GrowFakeOptions {
  /** Active webhook keys returned by get_grow_webhook_secret (newest first). */
  webhookKeys?: string[];
  tables?: Record<string, Row[]>;
}

export function makeGrowFakeService(options: GrowFakeOptions = {}) {
  const tables: Record<string, Row[]> = {
    payments: [],
    audit_log: [],
    engagements: [],
    people: [],
    tenants: [],
    payment_method_tokens: [],
    ...structuredClone(options.tables ?? {}),
  };
  const rpcCalls: { name: string; args: unknown }[] = [];

  function query(table: string) {
    const filters: ((row: Row) => boolean)[] = [];
    let op: 'select' | 'update' | 'insert' = 'select';
    let patch: Row = {};
    let inserted: Row[] = [];
    let returning = false;
    let insertError: { code: string; message: string } | null = null;
    let order: { col: string; asc: boolean } | null = null;
    let limitN: number | null = null;
    let rangeOf: [number, number] | null = null;

    const rows = () => (tables[table] ??= []);
    /** Reads a column, or an embedded one written as "embed.column". */
    const valueAt = (row: Row, path: string): unknown =>
      path.split('.').reduce<unknown>((value, key) => (value as Row | null | undefined)?.[key], row);
    const matches = () => rows().filter((row) => filters.every((f) => f(row)));

    const run = (): Row[] => {
      if (op === 'insert') return inserted;
      if (op === 'update') {
        const hit = matches();
        for (const row of hit) Object.assign(row, patch);
        return hit;
      }
      let hit = matches();
      if (order) {
        const { col, asc } = order;
        hit = [...hit].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (asc ? 1 : -1));
      }
      if (rangeOf) return hit.slice(rangeOf[0], rangeOf[1] + 1);
      return limitN == null ? hit : hit.slice(0, limitN);
    };

    const builder: Record<string, unknown> = {
      select: () => {
        if (op !== 'select') returning = true;
        return builder;
      },
      insert: (values: Row | Row[]) => {
        op = 'insert';
        inserted = (Array.isArray(values) ? values : [values]).map((v) => ({
          id: `${table}-${rows().length + 1}`,
          ...(table === 'notification_log' ? { created_at: new Date().toISOString() } : {}),
          ...v,
        }));
        // payments.provider_payment_ref is UNIQUE, as in the database.
        const duplicate = table === 'payments' && inserted.some((v) =>
          v.provider_payment_ref != null &&
          rows().some((r) => r.provider_payment_ref === v.provider_payment_ref));
        // notification_log: one row for each template and dunning_key, as in the database.
        const logKey = (r: Row) => {
          const key = (r.variables as Row | null | undefined)?.dunning_key;
          return key ? `${r.tenant_id}|${r.template_name}|${key}` : null;
        };
        const sentBefore = table === 'notification_log' && inserted.some((v) => logKey(v) && rows().some((r) => logKey(r) === logKey(v)));
        if (duplicate || sentBefore) {
          insertError = { code: '23505', message: 'duplicate key value violates unique constraint' };
          inserted = [];
        } else {
          rows().push(...inserted);
        }
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        order = { col, asc: opts?.ascending !== false };
        return builder;
      },
      limit: (n: number) => {
        limitN = n;
        return builder;
      },
      update: (values: Row) => {
        op = 'update';
        patch = values;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push((row) => valueAt(row, col) === val);
        return builder;
      },
      neq: (col: string, val: unknown) => {
        filters.push((row) => valueAt(row, col) !== val);
        return builder;
      },
      gt: (col: string, val: number) => {
        filters.push((row) => Number(valueAt(row, col)) > val);
        return builder;
      },
      gte: (col: string, val: string) => {
        filters.push((row) => String(valueAt(row, col)) >= val);
        return builder;
      },
      lte: (col: string, val: string) => {
        filters.push((row) => String(valueAt(row, col)) <= val);
        return builder;
      },
      contains: (col: string, val: Row | unknown[]) => {
        filters.push((row) => {
          const at = valueAt(row, col);
          if (Array.isArray(val)) return Array.isArray(at) && val.every((v) => at.includes(v));
          return Object.entries(val).every(([k, v]) => (at as Row | null | undefined)?.[k] === v);
        });
        return builder;
      },
      range: (from: number, to: number) => {
        rangeOf = [from, to];
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((row) => vals.includes(row[col]));
        return builder;
      },
      is: (col: string, val: unknown) => {
        filters.push((row) => (row[col] ?? null) === val);
        return builder;
      },
      not: (col: string, operator: 'is' | 'like', val: unknown) => {
        if (operator === 'like') {
          filters.push((row) => typeof row[col] === 'string' && !String(row[col]).startsWith(String(val).replace(/%$/, '')));
          return builder;
        }
        if (operator !== 'is') throw new Error(`fake service: not.${operator} is not supported`);
        filters.push((row) => (row[col] ?? null) !== val);
        return builder;
      },
      single: async () => {
        const [row] = run();
        if (insertError) return { data: null, error: insertError };
        return row ? { data: row, error: null } : { data: null, error: { message: 'not found' } };
      },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({ data: returning || op === 'select' ? run() : (run(), null), error: null }).then(
          resolve,
          reject,
        ),
    };
    return builder;
  }

  const service = {
    from: (table: string) => query(table),
    rpc: async (name: string, args: unknown) => {
      rpcCalls.push({ name, args });
      if (name === 'get_grow_webhook_secret') {
        return { data: (options.webhookKeys ?? []).map((k) => ({ webhook_secret: k })), error: null };
      }
      if (name === 'get_tenant_payment_credentials') {
        return {
          data: [{ payment_provider_public_key: 'page_code_123', payment_provider_secret_key: 'api_key' }],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  };

  return { service: service as never, tables, rpcCalls };
}
