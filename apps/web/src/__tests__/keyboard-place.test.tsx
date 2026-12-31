import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Link, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FocusKeeper } from '@/components/FocusKeeper';
import { PageName } from '@/components/PageName';
import { SkipLink } from '@/components/SkipLink';
import { DialogBox } from '@/components/ui/dialog-box';

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ name: 'Sunny Studio' }) }));
Element.prototype.scrollIntoView ??= () => {};

describe('pop-up box', () => {
  function Page({ onClosed }: { onClosed?: () => void }) {
    const [open, setOpen] = useState(false);
    const close = () => {
      setOpen(false);
      onClosed?.();
    };
    return (
      <>
        <button onClick={() => setOpen(true)}>Add season</button>
        {open && (
          <DialogBox label="Add a season" onClose={close}>
            <button onClick={close}>Close</button>
            <input aria-label="Name" />
            <button>Save</button>
          </DialogBox>
        )}
      </>
    );
  }

  it('has a name, takes the keyboard in, keeps Tab inside and gives the place back', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.tab();
    await user.keyboard('{Enter}');
    const box = screen.getByRole('dialog', { name: 'Add a season' });
    expect(box).toHaveFocus();
    for (const name of ['Close', 'Name', 'Save', 'Close']) {
      await user.tab();
      expect(document.activeElement).toHaveAccessibleName(name);
    }
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add season' })).toHaveFocus();
  });

  it('Escape never throws away what was typed', async () => {
    const user = userEvent.setup();
    render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Add season' }));
    await user.type(screen.getByLabelText('Name'), 'Spring');
    await user.keyboard('{Escape}');
    expect(screen.getByLabelText('Name')).toHaveValue('Spring');
  });
});

describe('the keyboard keeps its place on the page', () => {
  function Rows({ byMouse = false }: { byMouse?: boolean }) {
    const [editing, setEditing] = useState(false);
    return (
      <main>
        <FocusKeeper />
        <section aria-label="Contact details">
          {editing ? <p>Editing</p> : <button onClick={() => setEditing(true)}>{byMouse ? 'Change' : 'Edit'}</button>}
        </section>
      </main>
    );
  }

  it('goes to the part of the page a removed button was in', async () => {
    const user = userEvent.setup();
    render(<Rows />);
    await user.tab();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Contact details' })).toHaveFocus());
    act(() => (document.activeElement as HTMLElement).blur());
    expect(screen.getByRole('region', { name: 'Contact details' })).not.toHaveAttribute('tabindex');
  });

  it('leaves mouse users alone', async () => {
    const user = userEvent.setup();
    render(<Rows byMouse />);
    await user.click(screen.getByRole('button', { name: 'Change' }));
    await new Promise((r) => setTimeout(r, 200));
    expect(document.body).toHaveFocus();
  });
});

describe('page names', () => {
  beforeEach(() => {
    document.title = '';
  });

  function Site() {
    return (
      <MemoryRouter initialEntries={['/admin']}>
        <SkipLink />
        <PageName />
        <Link to="/admin/finance">Finance</Link>
        <Link to="/admin/people/1">Client</Link>
        <main id="main">
          <Routes>
            <Route path="/admin" element={<h1>Today</h1>} />
            <Route path="/admin/finance" element={<h1>Finance</h1>} />
            <Route path="/admin/people/1" element={<h1 data-tab-name="Client">Noa Example</h1>} />
          </Routes>
        </main>
      </MemoryRouter>
    );
  }

  it('puts each page in the browser tab and says a new one, not the first', async () => {
    render(<Site />);
    expect(document.title).toBe('Today · Sunny Studio');
    const said = document.querySelector('[aria-live]')!;
    expect(said).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole('link', { name: 'Finance' }));
    await waitFor(() => expect(document.title).toBe('Finance · Sunny Studio'));
    expect(said).toHaveTextContent('Finance');
  });

  it("never puts a client's name in the browser tab", async () => {
    render(<Site />);
    fireEvent.click(screen.getByRole('link', { name: 'Client' }));
    await waitFor(() => expect(document.title).toBe('Client · Sunny Studio'));
    expect(document.querySelector('[aria-live]')).toHaveTextContent('Noa Example');
  });

  it('the first Tab stop leads past the menu to the page', async () => {
    const user = userEvent.setup();
    render(<Site />);
    await user.tab();
    expect(document.activeElement).toHaveAttribute('href', '#main');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('main')).toHaveFocus();
  });
});
