import { openAmountMinor, useProjectRequests } from '@/features/jobs/lib/projectSummary';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useState, useMemo, useCallback, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { importPath } from '@/lib/importPath';
import { useTranslation } from 'react-i18next';
import {
  useReactTable,
  getCoreRowModel,
  getExpandedRowModel,
  type ExpandedState,
} from '@tanstack/react-table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { useDebounce } from '@/hooks/useDebounce';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { useSortState } from '@/hooks/useSortState';
import { TenantDB } from '@/lib/db';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared';
import { FilterToolbar } from '@/components/shared/table';
import { PersonSearch } from '@/features/people/components/PersonSearch';
import { useClasses } from '@/features/classes/hooks/useClasses';
import { useLevels } from '@/features/levels/hooks/useLevels';
import { useStudents } from '../hooks/useStudents';
import { useStudentListFilters } from '../hooks/useStudentListFilters';
import { useStudentsListLookups } from '../hooks/useStudentsListLookups';
import { STUDENT_LIST_DISPLAY_ENROLMENT_STATUSES } from '../lib/resolveEnrolledPersonIds';
import { DEFAULT_PERSON_SORT, type PersonSortField } from '../lib/personSort';
import { AdminEnrolStudentModal } from '@/features/enrolment/components/AdminEnrolStudentModal';
import { resolveGuardianEmail } from '@/features/enrolment/lib/resolveGuardianEmail';
import { useJobs } from '@/features/jobs/hooks/useJobs';
import { NEW_SHOOT_PATH, newShootState } from '@/features/jobs/lib/newShootRoute';
import type { JobRow } from '@/features/jobs/services/jobService';
import { StudentSlideOver } from './StudentSlideOver';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { useStudentsListColumns } from './students-list/useStudentsListColumns';
import { StudentsFilterDrawer } from './students-list/StudentsFilterDrawer';
import { StudentsTable } from './students-list/StudentsTable';
import { StudentsPagination } from './students-list/StudentsPagination';
import type { Person } from '@shared/schemas';
import { ClientActions, SelectionBar } from '@/features/client-actions/ClientActions';
import type { ClientTarget } from '@/features/client-actions/clientActionsService';
import { AddClientDialog } from '@/features/client-actions/AddClientDialog';
import { TrialForNewClient } from '@/features/client-actions/TrialForNewClient';
import { AddAdultClientDialog } from '@/features/client-actions/AddAdultClientDialog';
import { friendlyError } from '@/lib/userError';
import { MoveStudentsDialog } from '@/features/classes/components/MoveStudentsDialog';
import { fetchClassCounts } from '@/features/classes/moveStudents';
import { useOwed } from '@/features/finance-admin/hooks/useOwed';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
import { useOwnListColumns } from '@/features/own-columns/useOwnListColumns';
import { ChooseOwnColumns } from '@/features/own-columns/ChooseOwnColumns';
import { OwnColumnsService } from '@/features/own-columns/ownColumnsService';
import { ownListCsv, sortByOwnValue } from '@/features/own-columns/ownListRows';
import { downloadCsv } from '@/features/finance-admin/lib/csvExport';
import { datedCsvFilename } from '@/features/finance-admin/lib/financeAdminUtils';
import { createColumnHelper } from '@tanstack/react-table';
import { refreshClientLists } from '@/lib/clientLists';
export function StudentsList() {
  const { t, i18n } = useTranslation();
  const { labels } = useEntityLabels();
  // Follows "How do clients work with you?" (owner, 13 Nov 2026): without Classes there are no
  // class, level, age or enrol parts here, and a client's column lists their projects instead.
  const { classes: teachesClasses, projects, families } = useWorkModes();
  const withoutClasses = !teachesClasses;
  // Something to add a client to: a class, or a project. Appointments-only clients come from
  // their bookings (or Import).
  const canAdd = teachesClasses || projects;
  // Appointments only (owner yes, 31 Dec 2026): Add client saves one adult, ready to book.
  const addAdultOn = useIsReleased()('add_client_appointments') && !canAdd;
  const [addAdultOpen, setAddAdultOpen] = useState(false);
  const addLabel = withoutClasses ? t('pages.people.add_client') : t('pages.students.enrol_new_button');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const classIdFromUrl = searchParams.get('class');
  const engagementIdFromUrl = searchParams.get('engagement');
  const tenant = useTenant();
  const queryClient = useQueryClient();

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearchQuery = useDebounce(searchQuery);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [slideOverPersonId, setSlideOverPersonId] = useState<string | null>(null);
  const [highlightEngagementId, setHighlightEngagementId] = useState<string | null>(null);
  const [enrolModalStudent, setEnrolModalStudent] = useState<{
    personId: string;
    personName: string;
    personDateOfBirth?: string | null;
    familyId?: string | null;
    guardianEmail?: string | null;
    guardianName?: string | null;
  } | null>(null);

  const resetPage = useCallback(() => setPage(1), []);

  // Ticked rows, kept across pages and filters: the bar over the table acts on all of them
  // (owner, 2 Dec 2026: tick a few clients and email them, give them a price, enrol them...).
  const [selected, setSelected] = useState<Map<string, { person: Person; target: ClientTarget }>>(new Map());
  // Enrol for ticked clients: the usual enrol steps, one client after another.
  const [enrolQueue, setEnrolQueue] = useState<Person[]>([]);
  // Move to another class (owner, 15 Dec 2026): the ticked students, or the whole filtered class.
  const [moveOpen, setMoveOpen] = useState<'ticked' | 'whole' | null>(null);

  const { sortField, sortOrder, toggleSort } = useSortState<PersonSortField>(
    DEFAULT_PERSON_SORT.field,
    DEFAULT_PERSON_SORT.order
  );

  const { classes } = useClasses({ publicOnly: false });
  const { levels } = useLevels({ page: 1 });
  const filters = useStudentListFilters({ classes, classIdFromUrl, resetPage });
  const {
    statusFilter,
    selectedClasses,
    selectedLevels,
    selectedEnrolmentStatuses,
    selectedFamilies,
    minAge,
    maxAge,
  } = filters;
  // Filtered by one class (e.g. from Classes › Students): offer "Move the whole class".
  const singleClassId = teachesClasses && selectedClasses.length === 1 ? selectedClasses[0].value : null;
  const classCounts = useQuery({
    queryKey: queryKeys.classCounts(tenant?.id),
    queryFn: () => fetchClassCounts(tenant!.id),
    enabled: Boolean(tenant?.id) && Boolean(singleClassId),
  });
  const singleClassCount = singleClassId ? (classCounts.data?.get(singleClassId) ?? 0) : 0;

  // The studio's own columns in the list (owner, 24 Dec 2026): choose, search, sort, export.
  const ownColumnsOn = useIsReleased()('own_columns');
  const own = useOwnListColumns(ownColumnsOn);
  const [ownSort, setOwnSort] = useState<{ columnId: string; order: 'asc' | 'desc' } | null>(null);
  const [exporting, setExporting] = useState(false);

  const {
    students: listStudents,
    total,
    pageSize,
    isLoading,
    error,
    fetchAll,
  } = useStudents({
    allRows: ownSort !== null,
    ownSearch: ownColumnsOn,
    page,
    status: statusFilter,
    classIds: selectedClasses.map((c) => c.value),
    categoryIds: selectedLevels.map((l) => l.value),
    enrolmentStatuses: selectedEnrolmentStatuses.map((s) => s.value),
    accountIds: selectedFamilies.map((f) => f.value),
    minAge,
    maxAge,
    searchQuery: debouncedSearchQuery,
    sortField,
    sortOrder,
  });

  // Sorted by an own column: every matching client is read, sorted here, then shown a page at a time.
  const sortValuesQuery = useQuery({
    queryKey: queryKeys.ownValues('column', ownSort?.columnId),
    queryFn: () => OwnColumnsService.columnValues(ownSort!.columnId),
    enabled: ownSort !== null,
  });
  const students = useMemo(() => {
    if (!ownSort) return listStudents;
    const sorted = sortByOwnValue(listStudents, sortValuesQuery.data ?? new Map(), ownSort.order, i18n.language);
    return sorted.slice((page - 1) * pageSize, page * pageSize);
  }, [listStudents, ownSort, sortValuesQuery.data, page, pageSize, i18n.language]);

  // Fetch enrolments for current page students + class names in one batch
  const personIds = students.map((s) => s.id);
  const ownValuesQuery = useQuery({
    queryKey: queryKeys.ownValues('list', personIds, own.chosen.map((c) => c.id)),
    queryFn: () => OwnColumnsService.valuesFor(personIds, own.chosen.map((c) => c.id)),
    enabled: own.chosen.length > 0 && personIds.length > 0,
  });
  const enrolmentsQuery = useQuery({
    queryKey: queryKeys.studentsListEnrolments(tenant?.id, personIds),
    queryFn: async () => {
      if (!tenant || personIds.length === 0) return [];
      const { data, error } = await TenantDB.selectFor('engagements', tenant)
        .in('person_id', personIds)
        .in('status', [...STUDENT_LIST_DISPLAY_ENROLMENT_STATUSES]);
      if (error) throw error;
      return data || [];
    },
    enabled: !!tenant?.id && personIds.length > 0,
  });

  const { enrolmentsByPerson, familyMap, contactPrefsMap } = useStudentsListLookups({
    students,
    enrolments: enrolmentsQuery.data,
    enrolmentStatusFilterValues: selectedEnrolmentStatuses.map((s) => s.value),
  });

  const { jobs } = useJobs({ enabled: withoutClasses && projects });
  // "Still to pay" per client (projects): open payment requests on their projects.
  const { data: projectRequests = [] } = useProjectRequests(jobs.map((job) => job.engagement_id));
  // "Owes" for every studio once it is out (owner, 16 Dec 2026): the same numbers as Finance >
  // Owed to you (every kind of sale), not only projects.
  const owedReleased = useIsReleased()('owed_to_you');
  const { clients: owedClients } = useOwed({ enabled: owedReleased });
  const toPayByPerson = useMemo(() => {
    if (owedReleased) return new Map(owedClients.map((c) => [c.personId, c.totalMinor]));
    const personOf = new Map(jobs.map((job) => [job.engagement_id, job.person_id]));
    const map = new Map<string, number>();
    for (const request of projectRequests) {
      const personId = personOf.get(request.engagement_id);
      if (!personId) continue;
      map.set(personId, (map.get(personId) ?? 0) + openAmountMinor([request]));
    }
    return map;
  }, [jobs, projectRequests, owedReleased, owedClients]);

  const jobsByPerson = useMemo(() => {
    const map = new Map<string, JobRow[]>();
    for (const job of jobs) {
      const list = map.get(job.person_id) ?? [];
      list.push(job);
      map.set(job.person_id, list);
    }
    return map;
  }, [jobs]);

  const openNewShoot = useCallback(
    (person?: Person) =>
      navigate(NEW_SHOOT_PATH, {
        state: newShootState(person ? { id: person.id, name: person.name } : null),
      }),
    [navigate],
  );

  const openAddAction = () =>
    withoutClasses
      ? openNewShoot()
      : navigate('/enrol', { state: { mode: 'admin', from: '/admin/people' } });

  const openEnrolModal = useCallback((person: Person) => {
    const family = person.account_id ? familyMap.get(person.account_id) : undefined;
    setEnrolModalStudent({
      personId: person.id,
      personName: person.name,
      personDateOfBirth: person.date_of_birth,
      familyId: person.account_id,
      guardianEmail: resolveGuardianEmail({
        person,
        family: family ?? undefined,
      }),
      guardianName: family?.contact_person_name ?? null,
    });
  }, [familyMap]);

  const targetFor = useCallback(
    (person: Person): ClientTarget => {
      const family = person.account_id ? familyMap.get(person.account_id) : undefined;
      return {
        personId: person.id,
        name: person.name,
        email: resolveGuardianEmail({ person, family: family ?? undefined }),
        greetName: family?.contact_person_name ?? person.name,
        classHints: { birthDates: person.date_of_birth ? [person.date_of_birth] : [] },
      };
    },
    [familyMap],
  );

  const onToggleSelect = useCallback(
    (person: Person, on: boolean) =>
      setSelected((prev) => {
        const next = new Map(prev);
        if (on) next.set(person.id, { person, target: targetFor(person) });
        else next.delete(person.id);
        return next;
      }),
    [targetFor],
  );
  const selectedIds = useMemo(() => new Set(selected.keys()), [selected]);
  const pageTicked = students.filter((s) => selected.has(s.id)).length;
  const pageSelection: 'all' | 'some' | 'none' =
    students.length > 0 && pageTicked === students.length ? 'all' : pageTicked > 0 ? 'some' : 'none';
  const onTogglePage = (on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const person of students) {
        if (on) next.set(person.id, { person, target: targetFor(person) });
        else next.delete(person.id);
      }
      return next;
    });

  // Open the next client in the enrol queue once the previous one's enrol window has closed.
  useEffect(() => {
    if (enrolModalStudent || enrolQueue.length === 0) return;
    const [next, ...rest] = enrolQueue;
    setEnrolQueue(rest);
    openEnrolModal(next);
  }, [enrolModalStudent, enrolQueue, openEnrolModal]);

  const baseColumns = useStudentsListColumns({
    withoutClasses,
    canAdd,
    enrolmentsByPerson,
    familyMap,
    contactPrefsMap,
    jobsByPerson,
    toPayByPerson,
    currency: currencyOf(tenant?.currency),
    openEnrolModal,
    openNewShoot,
    // A name opens the person's own page, with everything about them.
    openDetails: (personId: string) => navigate(personPagePath(personId)),
    selectedIds,
    onToggleSelect,
  });

  // The chosen own columns go just before the row's actions.
  const columns = useMemo(() => {
    if (own.chosen.length === 0) return baseColumns;
    const helper = createColumnHelper<Person>();
    const extra = own.chosen.map((c) =>
      helper.display({
        id: `own:${c.id}`,
        header: c.name,
        cell: ({ row }) => (
          <span dir="auto">{ownValuesQuery.data?.get(row.original.id)?.[c.id] ?? ''}</span>
        ),
      }),
    );
    const at = baseColumns.findIndex((c) => c.id === 'actions');
    return at < 0 ? [...baseColumns, ...extra] : [...baseColumns.slice(0, at), ...extra, ...baseColumns.slice(at)];
  }, [baseColumns, own.chosen, ownValuesQuery.data]);

  const exportList = async () => {
    setExporting(true);
    try {
      const all = await fetchAll();
      const values = new Map(
        await Promise.all(own.columns.map(async (c) => [c.id, await OwnColumnsService.columnValues(c.id)] as const)),
      );
      const people = ownSort ? sortByOwnValue(all.people, values.get(ownSort.columnId) ?? new Map(), ownSort.order, i18n.language) : all.people;
      const csv = ownListCsv(people, own.columns, values, {
        name: t('pages.people.name_label'),
        email: t('pages.people.email_label'),
      });
      downloadCsv(csv, datedCsvFilename('clients', tenant?.subdomain ?? 'studio'));
    } finally {
      setExporting(false);
    }
  };

  const table = useReactTable({
    data: students,
    columns,
    state: {
      expanded,
      // Photographer clients: no age ("Adult" for everyone) or guardian columns.
      // No age without Classes; no parent column without "Parents pay for children".
      columnVisibility: {
        ...(withoutClasses ? { date_of_birth: false } : {}),
        ...(withoutClasses || !families ? { guardian: false } : {}),
        ...(owedReleased || (withoutClasses && projects) ? {} : { to_pay: false }),
      },
    },
    onExpandedChange: setExpanded,
    getRowCanExpand: () => true,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getRowId: (row) => row.id,
  });

  const handleSort = (field: PersonSortField) => {
    setOwnSort(null);
    toggleSort(field, () => setPage(1));
  };
  const handleOwnSort = (columnId: string) => {
    setOwnSort((prev) => ({
      columnId,
      order: prev?.columnId === columnId && prev.order === 'asc' ? 'desc' : 'asc',
    }));
    setPage(1);
  };

  useEffect(() => {
    if (!engagementIdFromUrl || !tenant?.id) return;

    let cancelled = false;
    void (async () => {
      const { data, error } = await TenantDB.selectFor('engagements', tenant)
        .select('person_id')
        .eq('id', engagementIdFromUrl)
        .maybeSingle();

      if (cancelled || error || !data?.person_id) return;

      setSlideOverPersonId(data.person_id as string);
      setHighlightEngagementId(engagementIdFromUrl);
    })();

    return () => {
      cancelled = true;
    };
  }, [engagementIdFromUrl, tenant]);

  return (
    <div className="space-y-4 p-4">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-3xl font-bold">{labels.contact.plural}</h1>
        <p className="text-gray-600">{t(withoutClasses ? 'pages.students.description_clients' : 'pages.students.description')}</p>
      </div>

      {/* Compact toolbar + collapsible filter drawer */}
      <FilterToolbar
        onOpenFilters={() => setFiltersOpen(true)}
        activeFilterCount={filters.activeFilterCount}
        activeFilters={filters.activeFilterChips}
        searchSlot={
          <PersonSearch
            value={searchQuery}
            onChange={(q) => {
              setSearchQuery(q);
              resetPage();
            }}
            isSearching={isLoading}
          />
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {ownColumnsOn && <ChooseOwnColumns columns={own.columns} chosen={own.chosen} onToggle={own.toggle} />}
            {ownColumnsOn && (
              <Button variant="outline" onClick={() => void exportList()} disabled={exporting || total === 0}>
                {exporting ? t('own_columns.exporting') : t('own_columns.export')}
              </Button>
            )}
            <Button variant="outline" data-tour="people-import" onClick={() => navigate(importPath('clients'))}>
              {t('import_button.label')}
            </Button>
            {teachesClasses && (
              <Button variant="outline" onClick={() => setAddOpen(true)}>
                {t('client_actions.add.button')}
              </Button>
            )}
            {canAdd && (
              <Button variant="primary" onClick={openAddAction}>
                {addLabel}
              </Button>
            )}
            {addAdultOn && (
              <Button variant="primary" onClick={() => setAddAdultOpen(true)}>
                {t('pages.people.add_client')}
              </Button>
            )}
          </div>
        }
      />

      {addAdultOpen && <AddAdultClientDialog onClose={() => setAddAdultOpen(false)} />}

      {addOpen && (
        <AddClientDialog
          onClose={() => setAddOpen(false)}
          trial={(added, done) => <TrialForNewClient added={added} onClose={done} />}
        />
      )}

      <StudentsFilterDrawer
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        filters={filters}
        withoutClasses={withoutClasses}
        showFamilies={families}
        hasClasses={classes.length > 0}
        levels={levels}
        resetPage={resetPage}
      />

      {/* Loading */}
      {isLoading && <div className="py-8 text-center text-gray-500">{t('common.loading')}</div>}

      {/* Error */}
      {error && (
        <div className="alert-error">
          {friendlyError(error, t)}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && students.length === 0 && (
        <EmptyState
          title={t('pages.students.empty_title')}
          message={t('pages.students.empty_message')}
          actionLabel={canAdd ? addLabel : addAdultOn ? t('pages.people.add_client') : undefined}
          onAction={canAdd ? openAddAction : addAdultOn ? () => setAddAdultOpen(true) : undefined}
        />
      )}

      {singleClassId && singleClassCount > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="sm" onClick={() => setMoveOpen('whole')}>
            {t('move_students.whole_class', { count: singleClassCount })}
          </Button>
          <span className="text-sm text-muted-foreground">{t('move_students.whole_class_hint')}</span>
        </div>
      )}

      <SelectionBar count={selected.size} onClear={() => setSelected(new Map())}>
        <ClientActions
          clients={[...selected.values()].map((entry) => entry.target)}
          extra={
            teachesClasses ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEnrolQueue([...selected.values()].map((entry) => entry.person))}
                >
                  {t('client_actions.enrol', { count: selected.size })}
                </Button>
                <Button variant="primary" size="sm" onClick={() => setMoveOpen('ticked')}>
                  {t('move_students.button')}
                </Button>
              </>
            ) : undefined
          }
        />
      </SelectionBar>

      {moveOpen && (
        <MoveStudentsDialog
          wholeClass={moveOpen === 'whole'}
          fromClassId={singleClassId}
          students={[...selected.values()].map(({ person }) => ({
            id: person.id,
            name: person.name,
            date_of_birth: person.date_of_birth,
          }))}
          onMoved={() => setSelected(new Map())}
          onClose={() => setMoveOpen(null)}
        />
      )}

      {/* Table */}
      {students.length > 0 && (
        <StudentsTable
          table={table}
          withoutClasses={withoutClasses}
          toPayLabel={owedReleased ? t('owed.box_title') : t('pages.people.still_to_pay')}
          sortField={sortField}
          sortOrder={sortOrder}
          onSort={handleSort}
          ownColumns={own.chosen}
          ownSort={ownSort}
          onOwnSort={handleOwnSort}
          enrolmentsByPerson={enrolmentsByPerson}
          familyMap={familyMap}
          contactPrefsMap={contactPrefsMap}
          jobsByPerson={jobsByPerson}
          onEnrol={canAdd ? (withoutClasses ? openNewShoot : openEnrolModal) : undefined}
          pageSelection={pageSelection}
          onTogglePage={onTogglePage}
        />
      )}

      {/* Pagination */}
      {total > pageSize && (
        <StudentsPagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
      )}

      {/* Slide-over */}
      {slideOverPersonId && (
        <StudentSlideOver
          personId={slideOverPersonId}
          highlightEngagementId={highlightEngagementId}
          onClose={() => {
            setSlideOverPersonId(null);
            setHighlightEngagementId(null);
          }}
        />
      )}

      {enrolModalStudent && (
        <AdminEnrolStudentModal
          isOpen={!!enrolModalStudent}
          personId={enrolModalStudent.personId}
          personName={enrolModalStudent.personName}
          personDateOfBirth={enrolModalStudent.personDateOfBirth}
          familyId={enrolModalStudent.familyId}
          guardianEmail={enrolModalStudent.guardianEmail}
          guardianName={enrolModalStudent.guardianName}
          onClose={() => setEnrolModalStudent(null)}
          onSuccess={() => {
            void refreshClientLists(queryClient);
          }}
        />
      )}
    </div>
  );
}
