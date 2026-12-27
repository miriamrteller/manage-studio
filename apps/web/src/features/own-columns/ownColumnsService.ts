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
        keep.map((v) => ({ ...v, person_id: personId, tenant_id: tenantId, updated_at: new Date().toISOString() })),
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
};
