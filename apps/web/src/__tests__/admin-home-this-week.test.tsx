// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { StudioThisWeek } from '@/features/admin-dashboard/components/StudioThisWeek';
import { studioWeekTiles } from '@/features/admin-dashboard/lib/studioWeekTiles';
import type { StudioWeekGlance } from '@/features/admin-dashboard/services/studioWeekService';
import type { WorkModes } from '@/features/settings/lib/workModes';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

/**
 * Owner, 17 Dec 2026: Home shows "Your studio this week", tailored to each studio and
 * refreshed by a daily read. Tiles follow the work modes, never the business type.
 */
const state = vi.hoisted(() => ({
  modes: { classes: true, projects: false, appointments: false, families: false } as WorkModes,
  query: { data: undefined as unknown, isLoading: false, isError: false },
}));

vi.mock('react-router-dom', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => (o ? `${key}${JSON.stringify(o)}` : key),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => state.modes }));
vi.mock('@/features/admin-dashboard/hooks/useStudioWeekGlance', () => ({ useStudioWeekGlance: () => state.query }));

afterEach(() => cleanup());

const day = {
  currency: 'ILS',
  students_enrolled: 86,
  new_enrolments_7d: 6,
  new_leads_7d: 5,
  leads_joined_month: 3,
  bookings_next_7d: 4,
  paid_month_minor: 1245000,
  paid_last_month_minor: 1090000,
};
const glance = (weekAgo: Partial<typeof day> | null): StudioWeekGlance => ({
  stat_date: '2026-12-17',
  computed_at: '2026-12-17T04:00:00Z',
  today: day,
  week_ago: weekAgo ? { ...day, ...weekAgo } : null,
});
const modes = (m: Partial<WorkModes>): WorkModes => ({ classes: false, projects: false, appointments: false, families: false, ...m });

describe('studioWeekTiles', () => {
  it('class studio: class figures, enquiries and money; no bookings', () => {
    const keys = studioWeekTiles(glance(null), modes({ classes: true })).map((t) => t.key);
    expect(keys).toEqual(['students_enrolled', 'new_enrolments', 'new_leads', 'leads_joined', 'paid_month']);
  });

  it('project studio: bookings to Projects, no class figures', () => {
    const tiles = studioWeekTiles(glance(null), modes({ projects: true }));
    expect(tiles.map((t) => t.key)).toEqual(['new_leads', 'leads_joined', 'bookings_next_7d', 'paid_month']);
    expect(tiles.find((t) => t.key === 'bookings_next_7d')?.to).toBe('/admin/projects');
  });

  it('appointments only: bookings open the Diary', () => {
    const tiles = studioWeekTiles(glance(null), modes({ appointments: true }));
    expect(tiles.find((t) => t.key === 'bookings_next_7d')?.to).toBe('/admin/bookings/diary');
  });

  it('compares with last week when the daily read has a row from 7 days ago', () => {
    const tiles = studioWeekTiles(glance({ students_enrolled: 82, new_enrolments_7d: 2, new_leads_7d: 7 }), modes({ classes: true }));
    expect(tiles.find((t) => t.key === 'students_enrolled')?.note).toEqual({ kind: 'change', diff: 4 });
    expect(tiles.find((t) => t.key === 'new_enrolments')?.note).toEqual({ kind: 'last_week', count: 2, diff: 4 });
    expect(tiles.find((t) => t.key === 'new_leads')?.note).toEqual({ kind: 'last_week', count: 7, diff: -2 });
  });

  it('no row from last week yet: no comparison is guessed', () => {
    const tiles = studioWeekTiles(glance(null), modes({ classes: true }));
    expect(tiles.find((t) => t.key === 'students_enrolled')?.note).toEqual({ kind: 'none' });
  });
});

describe('StudioThisWeek', () => {
  it('shows each tile as a link to its page, with money and the update time', () => {
    state.modes = modes({ classes: true });
    state.query = { data: glance({ students_enrolled: 82 }), isLoading: false, isError: false };
    render(<StudioThisWeek />);
    expect(screen.getByRole('heading', { name: 'pages.admin.this_week.title' })).toBeTruthy();
    const links = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/admin/people', '/admin/people', '/admin/leads', '/admin/leads', '/admin/finance']);
    expect(screen.getByText('86')).toBeTruthy();
    expect(screen.getByText(/12,450/)).toBeTruthy();
    expect(screen.getByText(/more_than_last_week/)).toBeTruthy();
    expect(screen.getByText(/pages\.admin\.this_week\.updated/).textContent).toContain('06:00');
  });

  it('never blocks Home: left out if the figures fail to load', () => {
    state.query = { data: undefined, isLoading: false, isError: true };
    const { container } = render(<StudioThisWeek />);
    expect(container.textContent).toBe('');
  });
});

describe('words', () => {
  it('every tile text exists in English and Hebrew', () => {
    const keys = ['title', 'updated', 'students_enrolled', 'new_enrolments', 'new_leads', 'leads_joined',
      'bookings_next_7d', 'paid_month', 'this_week', 'this_month', 'last_week', 'last_month',
      'same_as_last_week', 'more_than_last_week', 'fewer_than_last_week'];
    for (const lang of [en, he] as Array<{ pages: { admin: { this_week: Record<string, string> } } }>) {
      for (const k of keys) expect(lang.pages.admin.this_week[k], k).toBeTruthy();
    }
  });
});
