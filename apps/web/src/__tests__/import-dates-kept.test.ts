// @vitest-environment jsdom
/**
 * How a tab's dates were read is kept with the import, also where a studio's internet filter stops
 * the call with the file name and headings, and the tabs of a file follow the order chosen on one
 * of them, also on Import again (owner, 30 Dec 2026).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

interface Call {
  fn: string;
  args: Record<string, unknown>;
}
const h = vi.hoisted(() => ({ calls: [] as Call[], filter: false }));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      h.calls.push({ fn, args });
      if (h.filter && args.p_file_name) return { data: null, error: new Error('blocked page') };
      return { data: fn.startsWith('import_') ? { batch_id: 'b1', clients: 1 } : 1, error: null };
    },
  },
}));

import { datesForMapping, datesOfMapping, type DateOrder } from '@/features/import/sheetDates';
import { useTabDates } from '@/features/import/useTabDates';
import { FinanceImportService } from '@/features/finance-admin/import/financeImportService';
import { ClientImportService } from '@/features/students/import/clientImportService';

const mapping = { 'Paid on': 'date', ...datesForMapping({ order: 'month', turnBack: ['Paid on'] }) };
const file = { fileName: 'studio.xlsx', sheetName: 'Money', mapping };
const named = () => h.calls.filter((c) => c.fn.startsWith('name_')).map((c) => c.args);

describe('how the dates were read is kept with the import', () => {
  beforeEach(() => {
    h.calls = [];
    h.filter = false;
  });
  const imports = {
    money: () => FinanceImportService.importRows({ ...file, fileFingerprint: 'f', rows: [] }),
    clients: () => ClientImportService.nameBatches(['b1'], file).catch(() => 0),
  };

  it.each(['money', 'clients'] as const)('%s: once, with the file name and headings', async (kind) => {
    await imports[kind]();
    expect(named()).toHaveLength(1);
    expect(named()[0]).toMatchObject({ p_file_name: 'studio.xlsx', p_mapping: mapping });
  });

  it.each(['money', 'clients'] as const)('%s behind a filter: without the file name or any heading', async (kind) => {
    h.filter = true;
    await imports[kind]();
    expect(named()).toHaveLength(2);
    expect(named()[1]).toMatchObject({ p_file_name: '', p_sheet_name: '' });
    expect(JSON.stringify(named()[1])).not.toMatch(/Paid on|studio|Money/);
    expect(datesOfMapping(named()[1].p_mapping)).toEqual({ order: 'month', turnBack: ['1'] });
  });
});

describe('the tabs of one file', () => {
  const rows = [['Date'], ['03/04/2026']];
  const tab = (first: DateOrder | undefined) => {
    const onDateOrder = vi.fn();
    const sheet = { rows };
    const view = renderHook(({ dateOrder }) => useTabDates(sheet, 0, [{ index: 0, header: 'Date' }], { dateOrder, onDateOrder }), {
      initialProps: { dateOrder: first },
    });
    return { ...view, onDateOrder };
  };

  it("starts with last time's order on Import again, and says nothing of the other tabs", () => {
    const { result } = tab(undefined);
    act(() => result.current.start({ order: 'month', turnBack: [] }));
    expect(result.current).toMatchObject({ order: 'month', leads: false });
  });

  it('follows the order chosen on another tab, whatever it had last time', () => {
    const { result, rerender } = tab(undefined);
    act(() => result.current.start({ order: 'day', turnBack: [] }));
    rerender({ dateOrder: 'month' });
    expect(result.current).toMatchObject({ order: 'month', leads: true });
  });

  it('keeps its own answer, and once it is going in nothing changes it', () => {
    const { result, rerender, onDateOrder } = tab('month');
    act(() => result.current.setOrder('day'));
    expect(onDateOrder).toHaveBeenCalledWith('day');
    rerender({ dateOrder: 'month' });
    expect(result.current).toMatchObject({ order: 'day', leads: false });
    const other = tab('month');
    act(() => other.result.current.settle());
    other.rerender({ dateOrder: 'day' });
    expect(other.result.current.order).toBe('month');
  });
});
