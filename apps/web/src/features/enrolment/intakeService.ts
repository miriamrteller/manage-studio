import { supabase } from '@/lib/supabase';
import { currentClientLanguage } from '@/lib/clientLanguage';
import type { Tenant } from '@shared/schemas';
import { readGuestResume, resumeAdultFor, resumeFamilyFor, saveGuestResume } from './lib/guestResume';

export interface GuestFamilyIntakeInput {
  guardian: {
    name: string;
    email: string;
    phone?: string;
  };
  student: {
    name: string;
    dateOfBirth: string;
    gender?: 'male' | 'female' | 'other';
  };
}

export interface GuestFamilyIntakeResult {
  accountId: string;
  guardianPersonId: string;
  studentPersonId: string;
  guardianEmail: string;
}

export interface GuestAdultIntakeInput {
  name: string;
  email: string;
  phone?: string;
  dateOfBirth?: string;
}

export interface GuestAdultIntakeResult {
  personId: string;
  email: string;
}

export interface GuestEngagementIntakeResult {
  engagementId: string;
  enrolmentToken: string;
}

export class ExistingEmailError extends Error {
  constructor() {
    super('EXISTING_EMAIL');
    this.name = 'ExistingEmailError';
  }
}

export function isExistingEmailError(error: unknown): error is ExistingEmailError {
  if (error instanceof ExistingEmailError) return true;
  if (error instanceof Error) {
    return (
      error.message.includes('EXISTING_EMAIL') ||
      error.message.includes('people_tenant_id_email_key')
    );
  }
  return false;
}

function parseRpcError(error: { message?: string } | null, data: unknown): void {
  const message = error?.message ?? '';
  if (
    message.includes('EXISTING_EMAIL') ||
    message.includes('people_tenant_id_email_key')
  ) {
    throw new ExistingEmailError();
  }
  if (error?.message) {
    throw new Error(error.message);
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }
}

export class EnrolmentIntakeService {
  static async checkGuestEmailRegistered(tenant: Tenant, email: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('guest_enrolment_check_email', {
      p_subdomain: tenant.subdomain,
      p_email: email.trim().toLowerCase(),
    });

    parseRpcError(error, data);

    const row = data as { registered?: boolean } | null;
    // This browser made that record a moment ago (a reload, a second try): carry on with it.
    if (row?.registered && readGuestResume(tenant.id, email)) return false;
    return Boolean(row?.registered);
  }

  static async createGuestFamily(
    tenant: Tenant,
    input: GuestFamilyIntakeInput,
  ): Promise<GuestFamilyIntakeResult> {
    const { data, error } = await supabase.rpc('guest_enrolment_create_family', {
      p_subdomain: tenant.subdomain,
      p_guardian_name: input.guardian.name,
      p_guardian_email: input.guardian.email,
      p_guardian_phone: input.guardian.phone ?? '',
      p_student_name: input.student.name,
      p_student_dob: input.student.dateOfBirth,
    });

    try {
      parseRpcError(error, data);
    } catch (err) {
      // A second try from the browser that made this family: the same family, on to payment.
      const resumed =
        err instanceof ExistingEmailError
          ? resumeFamilyFor(tenant.id, input.guardian.email, input.student)
          : null;
      if (!resumed) throw err;
      return {
        accountId: resumed.accountId,
        guardianPersonId: resumed.guardianPersonId,
        studentPersonId: resumed.studentPersonId,
        guardianEmail: input.guardian.email.trim().toLowerCase(),
      };
    }

    const row = data as Record<string, string>;
    saveGuestResume(tenant.id, input.guardian.email, {
      kind: 'family',
      accountId: row.accountId,
      guardianPersonId: row.guardianPersonId,
      studentPersonId: row.studentPersonId,
      studentName: input.student.name,
      studentDob: input.student.dateOfBirth,
      savedAt: Date.now(),
    });
    return {
      accountId: row.accountId,
      guardianPersonId: row.guardianPersonId,
      studentPersonId: row.studentPersonId,
      guardianEmail: row.guardianEmail,
    };
  }

  static async createGuestAdult(
    tenant: Tenant,
    input: GuestAdultIntakeInput,
  ): Promise<GuestAdultIntakeResult> {
    const { data, error } = await supabase.rpc('guest_enrolment_create_adult', {
      p_subdomain: tenant.subdomain,
      p_name: input.name,
      p_email: input.email,
      p_phone: input.phone ?? '',
      p_date_of_birth: input.dateOfBirth ?? null,
    });

    try {
      parseRpcError(error, data);
    } catch (err) {
      // A second try from the browser that made this record: the same person, on to payment.
      const resumed = err instanceof ExistingEmailError ? resumeAdultFor(tenant.id, input.email) : null;
      if (!resumed) throw err;
      return { personId: resumed.personId, email: input.email.trim().toLowerCase() };
    }

    const row = data as Record<string, string>;
    saveGuestResume(tenant.id, input.email, { kind: 'adult', personId: row.personId, savedAt: Date.now() });
    return {
      personId: row.personId,
      email: row.email,
    };
  }

  /**
   * The studio already has this email and this browser didn't make it: the payment link goes
   * to that email (create-enrolment-intake "continue_known_email"). Always the same answer, so
   * nothing about the studio's records reaches whoever typed the email.
   */
  static async emailPayLinkToKnownEmail(
    tenant: Tenant,
    input: {
      email: string;
      student?: { name: string; dateOfBirth: string } | null;
      offeringId: string;
      seasonId: string;
    },
  ): Promise<void> {
    const { error } = await supabase.functions.invoke('create-enrolment-intake', {
      body: {
        action: 'continue_known_email',
        tenantSubdomain: tenant.subdomain,
        email: input.email.trim().toLowerCase(),
        student: input.student ?? null,
        offeringId: input.offeringId,
        seasonId: input.seasonId,
        clientLanguage: currentClientLanguage(),
      },
    });
    if (error) throw error;
  }

  static async createGuestEngagement(
    tenant: Tenant,
    input: { studentPersonId: string; offeringId: string; seasonId: string },
  ): Promise<GuestEngagementIntakeResult> {
    const { data, error } = await supabase.functions.invoke('create-enrolment-intake', {
      body: {
        action: 'create_engagement',
        tenantSubdomain: tenant.subdomain,
        studentPersonId: input.studentPersonId,
        offeringId: input.offeringId,
        seasonId: input.seasonId,
        clientLanguage: currentClientLanguage(),
      },
    });

    parseRpcError(error, data);

    const row = data as Record<string, string | undefined>;
    const engagementId = row.engagementId ?? row.engagement_id;
    const enrolmentToken = row.enrolmentToken ?? row.enrolment_token;
    if (!engagementId || !enrolmentToken) {
      throw new Error('Failed to create engagement token');
    }
    return { engagementId, enrolmentToken };
  }

  static async requestGuestAgeReview(
    tenant: Tenant,
    input: {
      studentPersonId: string;
      offeringId: string;
      seasonId: string;
      note: string;
    },
  ): Promise<{ engagementId: string }> {
    const { data, error } = await supabase.rpc('guest_enrolment_request_age_review', {
      p_subdomain: tenant.subdomain,
      p_student_person_id: input.studentPersonId,
      p_offering_id: input.offeringId,
      p_season_id: input.seasonId,
      p_note: input.note,
    });

    parseRpcError(error, data);

    const row = data as { engagementId?: string };
    if (!row?.engagementId) {
      throw new Error('Failed to create age review engagement');
    }
    return { engagementId: row.engagementId };
  }

  static async requestAgeReview(
    _tenant: Tenant,
    input: {
      personId: string;
      offeringId: string;
      seasonId: string;
      note: string;
    },
  ): Promise<{ engagementId: string }> {
    const { data, error } = await supabase.rpc('request_age_review_engagement', {
      p_person_id: input.personId,
      p_offering_id: input.offeringId,
      p_season_id: input.seasonId,
      p_note: input.note,
    });

    parseRpcError(error, data);

    const row = data as { engagementId?: string };
    if (!row?.engagementId) {
      throw new Error('Failed to create age review engagement');
    }
    return { engagementId: row.engagementId };
  }
}
