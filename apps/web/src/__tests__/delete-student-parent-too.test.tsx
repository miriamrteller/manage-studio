/**
 * Delete a student: an optional tick to delete their parent too (owner yes, 31 Dec 2026; found by
 * the daily tester: the parent and their email stayed behind and could not be found). The server
 * side (one delete, same checks) is in supabase/tests/client-import/50_delete_with_parent_test.sql.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { DeleteClientDialog } from '@/features/people/components/DeleteClientDialog';
import { PersonService } from '@/features/people/service';
import { renderInApp, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/features/whats-new/useEarlyFeatures', async (orig) => ({
  ...(await orig<object>()),
  useIsReleased: () => () => true,
}));

const withParent = { can_delete: true, deleted: false, blockers: [], people: 1, shoots: 0, parent_name: 'Test Parent' };
const both = { ...withParent, people: 2 };
const bothKept = { ...withParent, can_delete: false, blockers: ['payments'] };

function renderDialog(onDeleted = vi.fn()) {
  renderInApp(
    <DeleteClientDialog open onOpenChange={() => {}} personId="p-1" personName="Test Child" onDeleted={onDeleted} />,
    { path: '/' },
  );
  return onDeleted;
}

const tick = () => screen.findByRole('checkbox', { name: /Also delete their parent, Test Parent/ });

describe('Delete a student: parent too', () => {
  beforeEach(() => {
    setTenant('dance');
    vi.restoreAllMocks();
  });

  it('offers the parent unticked; ticked, deletes both in one call', async () => {
    const spy = vi
      .spyOn(PersonService, 'deleteClient')
      .mockResolvedValueOnce(withParent)
      .mockResolvedValueOnce(both)
      .mockResolvedValueOnce({ ...both, deleted: true });
    const onDeleted = renderDialog();
    const box = (await tick()) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(spy).toHaveBeenNthCalledWith(2, 'p-1', false, true);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(spy).toHaveBeenLastCalledWith('p-1', true, true);
  });

  it('left unticked, deletes only the student', async () => {
    const spy = vi
      .spyOn(PersonService, 'deleteClient')
      .mockResolvedValueOnce(withParent)
      .mockResolvedValueOnce(both)
      .mockResolvedValueOnce({ ...withParent, deleted: true });
    const onDeleted = renderDialog();
    await tick();
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(spy).toHaveBeenLastCalledWith('p-1', true);
  });

  it('does not offer a parent who must be kept (a payment), and the student can still go', async () => {
    vi.spyOn(PersonService, 'deleteClient').mockResolvedValueOnce(withParent).mockResolvedValueOnce(bothKept);
    renderDialog();
    expect(await screen.findByText("This can't be undone.")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete for good' })).toBeEnabled();
  });

  it('when the delete fails, says so and keeps the tick', async () => {
    vi.spyOn(PersonService, 'deleteClient')
      .mockResolvedValueOnce(withParent)
      .mockResolvedValueOnce(both)
      .mockRejectedValueOnce(new Error('network down'));
    renderDialog();
    const box = (await tick()) as HTMLInputElement;
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(((await tick()) as HTMLInputElement).checked).toBe(true);
  });

  it('a second press while deleting sends nothing more', async () => {
    let finish: (v: unknown) => void = () => {};
    const spy = vi
      .spyOn(PersonService, 'deleteClient')
      .mockResolvedValueOnce(withParent)
      .mockResolvedValueOnce(both)
      .mockReturnValueOnce(new Promise((r) => (finish = r)) as never);
    const onDeleted = renderDialog();
    await tick();
    const button = screen.getByRole('button', { name: 'Delete for good' });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    finish({ ...withParent, deleted: true });
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
