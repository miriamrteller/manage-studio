// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const studio = vi.hoisted(() => ({ classes: true }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ ...studio, appointments: true, projects: false }) }));

import { RecipientPreviewTable } from '@/features/notifications-admin/components/RecipientPreviewTable';

afterEach(cleanup);

describe('RecipientPreviewTable empty state', () => {
  it('says "no one matches" by default', () => {
    render(<RecipientPreviewTable recipients={[]} selectedEmails={new Set()} onSelectedEmailsChange={() => {}} />);
    expect(screen.getByRole('status').textContent).toBe('pages.notifications.preview_empty');
  });

  it('shows the reason instead when one is given', () => {
    render(
      <RecipientPreviewTable
        recipients={[]}
        selectedEmails={new Set()}
        onSelectedEmailsChange={() => {}}
        emptyMessage="This account's contact has no email address on file."
      />,
    );
    expect(screen.getByRole('status').textContent).toBe("This account's contact has no email address on file.");
  });
});

describe('RecipientPreviewTable headings (bug, 29 Dec 2026: shown as bare keys)', () => {
  it.each([
    [true, 'pages.notifications.classes_column'],
    [false, 'pages.notifications.classes_column_general'],
  ])('a studio with classes: %s', (classes, heading) => {
    studio.classes = classes;
    const row = { recipient_email: 'noa@example.com', recipient_name: 'Noa', person_id: 'p', account_member_id: null, account_name: 'Levi', class_names: 'Grade 1' };
    render(<RecipientPreviewTable recipients={[row]} selectedEmails={new Set()} onSelectedEmailsChange={() => {}} />);
    expect(screen.getByRole('columnheader', { name: heading })).toBeInTheDocument();
  });
});
