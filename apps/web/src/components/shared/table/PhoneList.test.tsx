// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PhoneList } from './PhoneList';

const cell = (text: string | RegExp) => screen.getByText(text).closest('td')!;

function People({ amount = 'Owes' }: { amount?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <table>
      <thead>
        <tr>
          <th data-phone="start"><input type="checkbox" aria-label="all" /></th>
          <th>Joined</th>
          <th data-phone="title"><button type="button">Name <span aria-hidden="true">↑</span></button></th>
          <th>{amount}</th>
          <th data-phone="hide">Source</th>
          <th><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><input type="checkbox" aria-label="one" /></td>
          <td>—</td>
          <td>Noa Levi</td>
          <td>₪210</td>
          <td>Card</td>
          <td><button type="button" onClick={() => setOpen(true)}>Open</button></td>
        </tr>
        {open && <tr><td colSpan={6}>More about Noa</td></tr>}
      </tbody>
    </table>
  );
}

describe('a list on a phone', () => {
  it('labels every detail from the table headings, with the name on top', () => {
    render(<PhoneList><People /></PhoneList>);
    expect(cell('₪210').dataset.label).toBe('Owes');
    expect(cell('Noa Levi').dataset).toMatchObject({ phone: 'title' });
    expect(cell('Noa Levi').dataset.label).toBeUndefined();
    expect(cell('Card').dataset.phone).toBe('hide');
    expect(screen.getByLabelText('one').closest('td')!.dataset.phone).toBe('start');
  });

  it('leaves out a line with nothing in it, never one with a button', () => {
    render(<PhoneList><People /></PhoneList>);
    expect(cell('—').dataset.empty).toBe('');
    expect(cell('Open').dataset.empty).toBeUndefined();
    expect(cell('Open').dataset.label).toBeUndefined();
  });

  it('follows the table when a row opens or the words change', async () => {
    const { rerender } = render(<PhoneList><People /></PhoneList>);
    fireEvent.click(screen.getByText('Open'));
    expect(cell('More about Noa').dataset.label).toBeUndefined();
    rerender(<PhoneList><People amount="חוב" /></PhoneList>);
    await waitFor(() => expect(cell('₪210').dataset.label).toBe('חוב'));
  });
});
