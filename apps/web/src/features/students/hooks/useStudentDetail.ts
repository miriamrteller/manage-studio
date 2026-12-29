import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { TenantDB } from '@/lib/db';
import { supabase } from '@/lib/supabase';
import {
  parseStudentBillingAccount,
  pickSavedCard,
  STUDENT_BILLING_ACCOUNT_SELECT,
  type StudentBillingAccount,
} from '../lib/studentBillingAccount';
import {
  PersonSchema,
  AccountSchema,
  AccountMemberSchema,
  ContactPreferencesSchema,
  EngagementSchema,
  OfferingSchema,
  type Offering,
  type Person,
  type AccountMember,
} from '@shared/schemas';

import { queryKeys } from '@/lib/queryKeys';
export interface AccountMemberWithName {
  id: string;
  role: AccountMember['role'];
  person_id: string;
  name: string;
}

export interface EngagementWithDetails {
  id: string;
  offering_id: string;
  season_id: string | null | undefined;
  status: string;
  billing_account_id: string | null | undefined;
  created_at: string;
  className: string | null;
  billingAccount: StudentBillingAccount | null;
}

export interface StudentPayment {
  id: string;
  engagement_id: string | null;
  charge_type: string;
  status: string;
  total_amount_minor: number;
  refund_amount_minor: number | null;
  currency: string;
  provider: string;
  payment_method?: string | null;
  paid_at: string | null;
  description: string | null;
}

/** Income from the studio's own spreadsheet that was linked to this client (24 Dec 2026). */
export interface StudentImportedIncome {
  id: string;
  income_date: string;
  amount_minor: number;
  job_name: string | null;
  description: string | null;
  payment_method: string | null;
  studio_method?: string | null;
  payer_email: string | null;
  extra?: unknown;
  receipt_comment?: string | null;
  receipt_book: string | null;
  receipt_number: string | null;
  /** The payment its receipt was made on, once made. */
  payment_id: string | null;
}

/**
 * useStudentDetail: All data needed for the StudentSlideOver panel.
 * Runs parallel queries — each independent of the others.
 */
export function useStudentDetail(personId: string | null) {
  const tenant = useTenant();
  const isReady = !!tenant?.id && !!personId;

  const personQuery = useQuery({
    queryKey: queryKeys.studentDetailPerson(tenant?.id, personId),
    queryFn: async () => {
      if (!tenant || !personId) throw new Error('Missing params');
      const { data, error } = await TenantDB.selectFor('people', tenant)
        .eq('id', personId)
        .single();
      if (error) throw error;
      return PersonSchema.parse(data);
    },
    enabled: isReady,
  });

  const familyQuery = useQuery({
    queryKey: queryKeys.studentDetailFamily(tenant?.id, personQuery.data?.account_id),
    queryFn: async () => {
      if (!tenant || !personQuery.data?.account_id) return null;
      const { data, error } = await TenantDB.selectFor('accounts', tenant)
        .eq('id', personQuery.data.account_id)
        .single();
      if (error) throw error;
      return AccountSchema.parse(data);
    },
    enabled: isReady && !!personQuery.data?.account_id,
  });

  const membersQuery = useQuery({
    queryKey: queryKeys.studentDetailMembers(tenant?.id, personQuery.data?.account_id),
    queryFn: async () => {
      if (!tenant || !personQuery.data?.account_id) return [];
      const { data, error } = await TenantDB.selectFor('account_members', tenant)
        .eq('account_id', personQuery.data.account_id);
      if (error) throw error;
      return (data || []).map((m: unknown) => AccountMemberSchema.parse(m));
    },
    enabled: isReady && !!personQuery.data?.account_id,
  });

  const guardianQuery = useQuery({
    queryKey: queryKeys.studentDetailGuardian(tenant?.id, familyQuery.data?.person_id),
    queryFn: async () => {
      if (!tenant || !familyQuery.data?.person_id) return null;
      const { data, error } = await TenantDB.selectFor('people', tenant)
        .eq('id', familyQuery.data.person_id)
        .single();
      if (error) throw error;
      return PersonSchema.parse(data);
    },
    enabled: isReady && !!familyQuery.data?.person_id,
  });

  const memberPeopleQuery = useQuery({
    queryKey: queryKeys.studentDetailMemberPeople(tenant?.id,
      (membersQuery.data ?? []).map((m) => m.person_id).join(',')),
    queryFn: async () => {
      const members = membersQuery.data ?? [];
      if (!tenant || members.length === 0) return new Map<string, Person>();

      const ids = [...new Set(members.map((m) => m.person_id))];
      const { data, error } = await TenantDB.selectFor('people', tenant).in('id', ids);
      if (error) throw error;

      return new Map(
        (data ?? []).map((row) => {
          const person = PersonSchema.parse(row);
          return [person.id, person] as const;
        }),
      );
    },
    enabled: isReady && (membersQuery.data?.length ?? 0) > 0,
  });

  const contactPrefsQuery = useQuery({
    queryKey: queryKeys.studentDetailContactPrefs(tenant?.id, personId),
    queryFn: async () => {
      if (!tenant || !personId) return null;
      const { data, error } = await TenantDB.selectFor('contact_preferences', tenant)
        .eq('person_id', personId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return ContactPreferencesSchema.parse(data);
    },
    enabled: isReady,
  });

  const enrolmentsQuery = useQuery({
    queryKey: queryKeys.studentDetailEnrolments(tenant?.id, personId),
    queryFn: async () => {
      if (!tenant || !personId) return [];
      const { data, error } = await TenantDB.selectFor('engagements', tenant)
        .eq('person_id', personId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []).map((e: unknown) => EngagementSchema.parse(e));
    },
    enabled: isReady,
  });

  const paymentsQuery = useQuery({
    queryKey: queryKeys.studentDetailPayments(tenant?.id, personId),
    queryFn: async (): Promise<StudentPayment[]> => {
      if (!tenant || !personId) return [];
      const { data, error } = await TenantDB.selectFor('payments', tenant)
        .eq('person_id', personId)
        .order('paid_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as StudentPayment[];
    },
    enabled: isReady,
  });

  // Earlier payments from the studio's own spreadsheet, linked to this client.
  const importedIncomeQuery = useQuery({
    queryKey: queryKeys.studentDetailImportedIncome(tenant?.id, personId),
    queryFn: async (): Promise<StudentImportedIncome[]> => {
      if (!tenant || !personId) return [];
      const { data, error } = await TenantDB.selectFor('imported_income', tenant)
        .eq('person_id', personId)
        .order('income_date', { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as StudentImportedIncome[];
    },
    enabled: isReady,
  });

  // Fetch classes for enrolments and billing accounts where set
  const enrolments = enrolmentsQuery.data ?? [];

  const classIdsToFetch = [...new Set(enrolments.map((e) => e.offering_id))];
  const billingIdsToFetch = [
    ...new Set(
      enrolments
        .map((e) => e.billing_account_id)
        .filter((id): id is string => !!id)
    ),
  ];

  const classesQuery = useQuery({
    queryKey: queryKeys.studentDetailClasses(tenant?.id, classIdsToFetch),
    queryFn: async () => {
      if (!tenant || classIdsToFetch.length === 0) return [];
      const { data, error } = await TenantDB.selectFor('offerings', tenant).in(
        'id',
        classIdsToFetch
      );
      if (error) throw error;
      return (data || []).map((c: unknown) => OfferingSchema.parse(c));
    },
    enabled: isReady && classIdsToFetch.length > 0,
  });

  const billingAccountsQuery = useQuery({
    queryKey: queryKeys.studentDetailBilling(tenant?.id, billingIdsToFetch),
    queryFn: async () => {
      if (!tenant || billingIdsToFetch.length === 0) return [];
      const { data, error } = await supabase
        .from('billing_accounts')
        .select(STUDENT_BILLING_ACCOUNT_SELECT)
        .eq('tenant_id', tenant.id)
        .in('id', billingIdsToFetch);
      if (error) throw error;
      const accounts = (data || [])
        .map((a: unknown) => parseStudentBillingAccount(a))
        .filter((a): a is StudentBillingAccount => a !== null);
      // Card studios: show the saved card used for monthly charges. Offline studios have none.
      return Promise.all(
        accounts.map(async (account) => {
          const { data: cards } = await supabase.rpc('get_billing_account_payment_method', {
            p_billing_account_id: account.id,
          });
          return { ...account, savedCard: pickSavedCard(cards) };
        }),
      );
    },
    enabled: isReady && billingIdsToFetch.length > 0,
  });

  const classMap = new Map<string, Offering>(
    (classesQuery.data ?? []).map((c) => [c.id, c])
  );
  const billingMap = new Map<string, StudentBillingAccount>(
    (billingAccountsQuery.data ?? []).map((a) => [a.id, a])
  );

  const enrolmentsWithDetails: EngagementWithDetails[] = enrolments.map((e) => ({
    id: e.id,
    offering_id: e.offering_id,
    season_id: e.season_id,
    status: e.status,
    billing_account_id: e.billing_account_id,
    created_at: e.created_at,
    className: classMap.get(e.offering_id)?.name ?? null,
    billingAccount: e.billing_account_id ? (billingMap.get(e.billing_account_id) ?? null) : null,
  }));

  const isLoading =
    personQuery.isLoading ||
    enrolmentsQuery.isLoading ||
    contactPrefsQuery.isLoading;

  const membersWithNames: AccountMemberWithName[] = (membersQuery.data ?? []).map((member) => ({
    id: member.id,
    role: member.role,
    person_id: member.person_id,
    name: memberPeopleQuery.data?.get(member.person_id)?.name ?? '—',
  }));

  return {
    person: personQuery.data,
    family: familyQuery.data ?? null,
    guardian: guardianQuery.data ?? null,
    /** Whose client page it is (the child's parent) isn't known yet. */
    guardianLoading: familyQuery.isLoading || guardianQuery.isLoading,
    members: membersWithNames,
    contactPrefs: contactPrefsQuery.data ?? null,
    enrolments: enrolmentsWithDetails,
    engagementRecords: enrolments,
    offerings: classesQuery.data ?? [],
    payments: paymentsQuery.data ?? [],
    importedIncome: importedIncomeQuery.data ?? [],
    paymentsLoading: paymentsQuery.isLoading || importedIncomeQuery.isLoading,
    paymentsFailed: paymentsQuery.isError || importedIncomeQuery.isError,
    isLoading,
    error: personQuery.error,
  };
}
