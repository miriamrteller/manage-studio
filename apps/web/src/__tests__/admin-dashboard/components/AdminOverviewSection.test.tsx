import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AdminOverviewSection } from '@/features/admin-dashboard/components/AdminOverviewSection';
import { NoActiveSeasonError } from '@/features/admin-dashboard/services/adminDashboardService';

vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

const labelsState = vi.hoisted(() => ({ teachesClasses: true }));
vi.mock('@/hooks/useWorkModes', () => ({
  useWorkModes: () => ({ classes: labelsState.teachesClasses, projects: false, appointments: true, families: true }),
}));

const enrolmentsState = vi.hoisted(() => ({ open: false }));
vi.mock('@/hooks/useHasClassEnrolments', () => ({ useHasClassEnrolments: () => enrolmentsState.open }));

vi.mock('@/features/admin-dashboard/components/OverviewStatsGrid', () => ({
  OverviewStatsGrid: ({ isLoading }: { isLoading: boolean }) => (
    <div data-testid="stats-grid" data-loading={String(isLoading)} />
  ),
}));

vi.mock('@/features/admin-dashboard/components/QuickActionsRow', () => ({
  QuickActionsRow: () => <div data-testid="quick-actions" />,
}));

vi.mock('@/features/admin-dashboard/components/TodaysClassesTable', () => ({
  TodaysClassesTable: () => <div data-testid="classes-table" />,
}));

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
  }) => <button onClick={onClick}>{children}</button>,
}));

describe('AdminOverviewSection', () => {
  const baseProps = {
    overview: undefined,
    isLoading: false,
    error: null,
    onRefresh: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    labelsState.teachesClasses = true;
    enrolmentsState.open = false;
  });

  // Wrong-kind wording bug (24 Dec 2026): Home showed "Today's classes" to studios without classes.
  it("Today's classes: shown with Classes, or while class enrolments are open; not otherwise", () => {
    const { unmount } = render(<AdminOverviewSection {...baseProps} />);
    expect(screen.getByTestId('classes-table')).toBeInTheDocument();
    unmount();

    labelsState.teachesClasses = false;
    const second = render(<AdminOverviewSection {...baseProps} />);
    expect(screen.queryByTestId('classes-table')).not.toBeInTheDocument();
    expect(screen.queryByText('pages.admin.overview.todays_classes')).not.toBeInTheDocument();
    second.unmount();

    enrolmentsState.open = true;
    render(<AdminOverviewSection {...baseProps} />);
    expect(screen.getByTestId('classes-table')).toBeInTheDocument();
  });

  it('Classes off: no season box (seasons are part of Classes)', () => {
    labelsState.teachesClasses = false;
    const { container } = render(<AdminOverviewSection {...baseProps} error={new NoActiveSeasonError()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders NoActiveSeasonError UI with blue banner', () => {
    render(<AdminOverviewSection {...baseProps} error={new NoActiveSeasonError()} />);
    expect(
      screen.getByText('pages.admin.overview.no_active_season'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('stats-grid')).not.toBeInTheDocument();
  });

  it('shows go-to-seasons button for NoActiveSeasonError', () => {
    render(<AdminOverviewSection {...baseProps} error={new NoActiveSeasonError()} />);
    expect(
      screen.getByText('pages.admin.overview.go_to_seasons'),
    ).toBeInTheDocument();
  });

  it('renders generic error with retry button', () => {
    render(<AdminOverviewSection {...baseProps} error={new Error('boom')} />);
    expect(screen.getByText('errors.dashboard_load_failed')).toBeInTheDocument();
    expect(screen.getByText('common.try_again')).toBeInTheDocument();
  });

  it('retry button calls onRefresh', () => {
    const onRefresh = vi.fn();
    render(
      <AdminOverviewSection {...baseProps} error={new Error('boom')} onRefresh={onRefresh} />,
    );
    fireEvent.click(screen.getByText('common.try_again'));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('renders stats grid, quick actions, and classes table on happy path', () => {
    render(<AdminOverviewSection {...baseProps} error={null} />);
    expect(screen.getByTestId('stats-grid')).toBeInTheDocument();
    expect(screen.getByTestId('quick-actions')).toBeInTheDocument();
    expect(screen.getByTestId('classes-table')).toBeInTheDocument();
  });

  it('passes isLoading=true to stats grid when loading', () => {
    render(<AdminOverviewSection {...baseProps} isLoading={true} />);
    const grid = screen.getByTestId('stats-grid');
    expect(grid).toHaveAttribute('data-loading', 'true');
  });
});
