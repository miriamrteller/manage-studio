import { BaseService } from '@/services/base.service';
import { TenantDB } from '@/lib/db';
import { supabase } from '@/lib/supabase';
import type { Tenant } from '@shared/schemas';
import {
  resolveAppointmentPenalty,
  type AppointmentCloseAction,
} from '@/features/scheduling/lib/resolveAppointmentPenalty';
import type { BookingSettings } from '@/features/scheduling/bookingSettingsService';
import { engagementDiscountFromRow } from '@shared/classCharge';
import { bookingTotalMinor } from '@shared/packageBooking';
import { personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';
import { currencyOf } from '@shared/currency';

export interface AppointmentRow {
  id: string;
  status: string;
  booked_starts_at: string;
  booked_ends_at: string;
  google_event_id: string | null;
  payment_received_at: string | null;
  cancellation_reason: string | null;
  penalty_applied_at: string | null;
  offering_name: string | null;
  /** The booking's price (the offering's), for "Record a payment". */
  price_minor: number | null;
  currency: string | null;
  client_name: string | null;
  client_email: string | null;
  client_phone?: string | null;
  /** The client, for a link to their page. */
  person_id: string | null;
  /** It is a project (a shoot): it has its own page. */
  is_project?: boolean;
  /** Where the video call is, when the package has one. */
  video_link: string | null;
  /** What the client picked when booking (@shared/bookingTexts). */
  booking_answer: unknown;
  /** Booked with a code that made it free. */
  free_with_code: boolean;
}

/** A client's payment for a booking that can go back through the provider. */
export interface RefundableBookingPayment {
  id: string;
  leftMinor: number;
  currency: string;
}

export class AppointmentsService extends BaseService {
  /** Every booking, newest first; with `personId`, only that person's. */
  static async list(tenant: Tenant, personId?: string): Promise<AppointmentRow[]> {
    return this.withRetry(async () => {
      let query = supabase
        .from('engagements')
        .select(
          'id, status, person_id, booked_starts_at, booked_ends_at, google_event_id, payment_received_at, cancellation_reason, penalty_applied_at, booking_answer, discount_minor, first_discount_minor, discount_lines, offerings(name, price_minor, currency, video_link), people(name, email, emergency_contact_phone, contact_preferences(whatsapp_number)), job_details(engagement_id)',
        )
        .eq('tenant_id', tenant.id)
        .not('booked_starts_at', 'is', null);
      if (personId) query = query.eq('person_id', personId);
      const { data, error } = await query.order('booked_starts_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map((row: Record<string, unknown>) => {
        const offering = row.offerings as
          | { name?: string; price_minor?: number; currency?: string; video_link?: string | null }
          | null;
        const person = row.people as (PersonPhoneRow & { name?: string; email?: string }) | null;
        return {
          id: row.id as string,
          status: row.status as string,
          booked_starts_at: row.booked_starts_at as string,
          booked_ends_at: row.booked_ends_at as string,
          google_event_id: (row.google_event_id as string | null) ?? null,
          payment_received_at: (row.payment_received_at as string | null) ?? null,
          cancellation_reason: (row.cancellation_reason as string | null) ?? null,
          penalty_applied_at: (row.penalty_applied_at as string | null) ?? null,
          offering_name: offering?.name ?? null,
          price_minor: offering?.price_minor ?? null,
          currency: offering?.currency ?? null,
          client_name: person?.name ?? null,
          client_email: person?.email ?? null,
          client_phone: personPhoneFromRow(person),
          person_id: (row.person_id as string | null) ?? null,
          is_project: [row.job_details].flat().some(Boolean),
          video_link: offering?.video_link ?? null,
          booking_answer: row.booking_answer ?? null,
          free_with_code:
            (offering?.price_minor ?? 0) > 0 &&
            engagementDiscountFromRow(row).lines.some((line) => line.kind === 'coupon') &&
            bookingTotalMinor(offering?.price_minor ?? 0, row) === 0,
        };
      });
    }, 'AppointmentsService.list');
  }

  /** What the client paid for this booking that can go back by itself (not cash or a transfer). */
  static async refundablePayments(tenant: Tenant, engagementId: string): Promise<RefundableBookingPayment[]> {
    return this.withRetry(async () => {
      const { data, error } = await supabase
        .from('payments')
        .select('id, provider, provider_payment_ref, total_amount_minor, refund_amount_minor, currency, charge_type')
        .eq('tenant_id', tenant.id)
        .eq('engagement_id', engagementId)
        .in('status', ['succeeded', 'partially_refunded']);
      if (error) throw error;
      return (data ?? [])
        .filter((p) => p.charge_type !== 'refund' && p.provider !== 'manual' && p.provider_payment_ref)
        .map((p) => ({
          id: p.id as string,
          leftMinor: (p.total_amount_minor as number) - ((p.refund_amount_minor as number | null) ?? 0),
          currency: currencyOf(p.currency),
        }))
        .filter((p) => p.leftMinor > 0);
    }, 'AppointmentsService.refundablePayments');
  }

  /** The payments received for a booking, newest first: each has its receipt. */
  static async receivedPayments(tenant: Tenant, engagementId: string): Promise<string[]> {
    return this.withRetry(async () => {
      const { data, error } = await supabase
        .from('payments')
        .select('id, charge_type')
        .eq('tenant_id', tenant.id)
        .eq('engagement_id', engagementId)
        .in('status', ['succeeded', 'partially_refunded'])
        .order('paid_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).filter((p) => p.charge_type !== 'refund').map((p) => p.id as string);
    }, 'AppointmentsService.receivedPayments');
  }

  /** Gives a payment back in full, through the same step as Finance's Refund button. */
  static async refund(paymentId: string, reason: string): Promise<boolean> {
    const { data, error } = await supabase.functions.invoke('process-refund', { body: { payment_id: paymentId, reason } });
    return !error && (data as { ok?: boolean } | null)?.ok === true;
  }

  /**
   * Close an appointment (cancel or no-show).
   * When `penaltiesEnabled`, applies late-cancel / no-show reason + optional retained-payment marker.
   */
  static async close(
    tenant: Tenant,
    row: AppointmentRow,
    action: AppointmentCloseAction,
    options: { penaltiesEnabled: boolean; settings: BookingSettings | null },
  ): Promise<void> {
    return this.withRetry(async () => {
      let cancellation_reason = 'admin_cancelled';
      let penalty_applied_at: string | null = null;

      if (options.penaltiesEnabled && options.settings) {
        const resolved = resolveAppointmentPenalty({
          action,
          bookedStartsAt: row.booked_starts_at,
          lateCancelHours: options.settings.late_cancel_hours,
          retainPaymentOnPenalty: options.settings.retain_payment_on_penalty,
          wasPaid: Boolean(row.payment_received_at) || row.status === 'active' || row.status === 'pending_waiver',
        });
        cancellation_reason = resolved.cancellation_reason;
        penalty_applied_at = resolved.penalty_applied_at;
      } else if (action === 'no_show') {
        cancellation_reason = 'no_show';
      }

      const { error } = await TenantDB.update('engagements', tenant, row.id, {
        status: 'cancelled',
        cancelled_at: new Date().toISOString(),
        cancellation_reason,
        penalty_applied_at,
      });
      if (error) throw error;
      await this.logAudit(tenant, 'UPDATE', 'engagements', row.id);

      try {
        await supabase.functions.invoke('google-calendar-sync-event', {
          body: { engagement_id: row.id, action: 'delete' },
        });
      } catch (e) {
        console.warn('[AppointmentsService.close] gcal delete failed', e);
      }
    }, 'AppointmentsService.close');
  }

  /** @deprecated Prefer `close` — kept for call sites that only need plain cancel. */
  static async cancel(tenant: Tenant, id: string): Promise<void> {
    const rows = await this.list(tenant);
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error('Appointment not found');
    return this.close(tenant, row, 'cancel', { penaltiesEnabled: false, settings: null });
  }
}
