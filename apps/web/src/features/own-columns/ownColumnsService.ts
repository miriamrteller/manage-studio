import { supabase } from '@/lib/supabase';
import { OWN_LABEL_MAX, OWN_VALUE_MAX } from '@shared/ownColumns';

/** One of the studio's own columns (owner, 24 Dec 2026). */
export interface OwnColumn {
  id: string;
  name: string;
  hidden: boolean;
  /** Sounds private (health, ID, bank ...): admins only, never teachers. */
  private: boolean;
  teachers_can_see: boolean;
}

/** A value a later sheet brought that differs from the client's: waits for the studio. */
export interface OwnValueDifference {
  id: string;
  column_id: string;
  value: string;
}

export interface ClientOwnValues {
  /** column id -> value */
  values: Record<string, string>;
  differences: OwnValueDifference[];
}

/** The studio's own columns and each client's values in them. Admins only (RLS). */
export const OwnColumnsService = {
  async list(): Promise<OwnColumn[]> {
    const { data, error } = await supabase
      .from('own_columns')
      .select('id, name, hidden, private, teachers_can_see')
      .eq('kind', 'client')
      .order('name');
    if (error) throw error;
    return data ?? [];
  },

  async forClient(personId: string): Promise<ClientOwnValues> {
    const [values, differences] = await Promise.all([
      supabase.from('client_own_values').select('column_id, value').eq('person_id', personId),
      supabase
        .from('client_own_value_differences')
        .select('id, column_id, value')
        .eq('person_id', personId)
        .order('created_at'),
    ]);
    if (values.error) throw values.error;
    if (differences.error) throw differences.error;
    return {
      values: Object.fromEntries((values.data ?? []).map((v) => [v.column_id, v.value])),
      differences: differences.data ?? [],
    };
  },

  /** Saves the client's values as typed: an emptied box removes the value. */
  async saveForClient(tenantId: string, personId: string, values: Record<string, string>): Promise<void> {
    const keep = Object.entries(values)
      .map(([column_id, v]) => ({ column_id, value: v.trim().slice(0, OWN_VALUE_MAX) }))
      .filter((v) => v.value);
    const emptied = Object.entries(values)
      .filter(([, v]) => !v.trim())
      .map(([column_id]) => column_id);
    if (keep.length) {
      const { error } = await supabase.from('client_own_values').upsert(
        // batch_id null: the studio's own edit, which undoing an import leaves alone.
        keep.map((v) => ({
          ...v,
          person_id: personId,
          tenant_id: tenantId,
          batch_id: null,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: 'person_id,column_id' },
      );
      if (error) throw error;
    }
    if (emptied.length) {
      const { error } = await supabase
        .from('client_own_values')
        .delete()
        .eq('person_id', personId)
        .in('column_id', emptied);
      if (error) throw error;
    }
  },

  /** "Use the sheet's": the waiting value replaces the client's. */
  async takeDifference(tenantId: string, personId: string, difference: OwnValueDifference): Promise<void> {
    const { error } = await supabase.from('client_own_values').upsert(
      {
        person_id: personId,
        column_id: difference.column_id,
        tenant_id: tenantId,
        value: difference.value,
        batch_id: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'person_id,column_id' },
    );
    if (error) throw error;
    await OwnColumnsService.dropDifference(difference.id);
  },

  /** "Keep mine": the waiting value goes. */
  async dropDifference(id: string): Promise<void> {
    const { error } = await supabase.from('client_own_value_differences').delete().eq('id', id);
    if (error) throw error;
  },

  /** Settings > Your columns: rename, hide, who can see it. */
  async update(
    id: string,
    patch: Partial<Pick<OwnColumn, 'name' | 'hidden' | 'private' | 'teachers_can_see'>>,
  ): Promise<void> {
    const row: typeof patch & { updated_at: string } = { ...patch, updated_at: new Date().toISOString() };
    if (row.name !== undefined) row.name = row.name.trim().replace(/\s+/g, ' ').slice(0, OWN_LABEL_MAX);
    // A private column is never shown to teachers.
    if (row.private) row.teachers_can_see = false;
    const { error } = await supabase.from('own_columns').update(row).eq('id', id);
    if (error) throw error;
  },

  /** One column from two: the second's values fill the first's blanks; different ones wait. */
  async join(keepId: string, mergeId: string): Promise<{ moved: number; different: number }> {
    const { data, error } = await supabase.rpc('own_columns_join', { p_keep: keepId, p_merge: mergeId });
    if (error) throw error;
    return data as unknown as { moved: number; different: number };
  },

  /** Deletes the column and every client's value in it. */
  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('own_columns').delete().eq('id', id);
    if (error) throw error;
  },

  /** The Clients list: values in the chosen columns for the clients on screen. */
  async valuesFor(personIds: readonly string[], columnIds: readonly string[]): Promise<Map<string, Record<string, string>>> {
    const out = new Map<string, Record<string, string>>();
    if (personIds.length === 0 || columnIds.length === 0) return out;
    const { data, error } = await supabase
      .from('client_own_values')
      .select('person_id, column_id, value')
      .in('person_id', [...personIds])
      .in('column_id', [...columnIds]);
    if (error) throw error;
    for (const v of data ?? []) out.set(v.person_id, { ...(out.get(v.person_id) ?? {}), [v.column_id]: v.value });
    return out;
  },

  /** Every client's value in one column (sorting or exporting the Clients list), 1000 at a time. */
  async columnValues(columnId: string): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let from = 0; from < OWN_LIST_MAX; from += 1000) {
      const { data, error } = await supabase
        .from('client_own_values')
        .select('person_id, value')
        .eq('column_id', columnId)
        .order('person_id')
        .range(from, from + 999);
      if (error) throw error;
      for (const v of data ?? []) out.set(v.person_id, v.value);
      if ((data ?? []).length < 1000) break;
    }
    return out;
  },

  /** Clients with a value containing the search words, in any column the caller may see. */
  async personIdsMatching(search: string): Promise<string[]> {
    const q = search.trim();
    if (!q) return [];
    const { data, error } = await supabase
      .from('client_own_values')
      .select('person_id')
      .ilike('value', `%${likeEscape(q)}%`)
      .limit(OWN_SEARCH_MAX);
    if (error) throw error;
    return [...new Set((data ?? []).map((v) => v.person_id))];
  },
};

/** Most clients a search by own column adds to the Clients list. */
export const OWN_SEARCH_MAX = 500;

/** Most clients read when the Clients list is sorted by an own column, or exported. */
export const OWN_LIST_MAX = 10000;

/** % and _ typed by the studio are letters, not wildcards. */
export function likeEscape(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

