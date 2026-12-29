import { supabase } from '@/lib/supabase';
import { currentClientLanguage } from '@/lib/clientLanguage';

export interface BookableOffering {
  id: string;
  name: string;
  duration_mins: number | null;
  /** Null when the price is on request. */
  price_minor: number | null;
  currency: string;
  location: string | null;
  /** Clients can pick a time and book instantly (false = they can't book online). */
  online_booking: boolean;
  price_display: 'show' | 'from' | 'on_request';
  /** Clients ask for a quote (true), or not (false); null = follow the studio's ticks. */
  quote_request?: boolean | null;
  /** Names, a question and its answers per language (@shared/bookingTexts). */
  booking_texts?: unknown;
  /** It is a video call; the link comes only after booking. */
  has_video_link?: boolean;
  /** The time is let go when it isn't paid within hold_expiry_mins. */
  release_unpaid?: boolean;
  hold_expiry_mins?: number | null;
  /** The studio's first and last bookable day (Israel dates); null = no limit. */
  bookable_from?: string | null;
  bookable_until?: string | null;
  /** The last bookable day has passed. */
  booking_closed?: boolean;
  /** A client who cancels in time gets the money back, and until how many hours before. */
  refund_on_client_cancel?: boolean | null;
  late_cancel_hours?: number | null;
}

export interface AvailableSlot {
  starts_at: string;
  ends_at: string;
}

export interface PrepareBookingResult {
  engagement_id: string;
  hold_id: string;
  token: string;
  redirect_path: string;
}

/**
 * Public booking client. Availability + holds run through SECURITY DEFINER RPCs;
 * checkout bootstrap runs through the prepare-booking-checkout Edge Function,
 * which reuses the existing enrolment payment/finalise spine.
 */
export const BookingService = {
  /**
   * Busy times from the studio's Google Calendar, for greying out taken days
   * on the shoot request calendar. Not connected, or any error: no busy times
   * (a request is never blocked because the calendar could not be read).
   */
  async getCalendarBusy(subdomain: string, timeMin: string, timeMax: string): Promise<Array<{ start: string; end: string }>> {
    try {
      const { data, error } = await supabase.functions.invoke('google-calendar-freebusy', {
        body: { subdomain, time_min: timeMin, time_max: timeMax },
      });
      if (error || !data || !Array.isArray((data as { busy?: unknown }).busy)) return [];
      return (data as { busy: Array<{ start: string; end: string }> }).busy;
    } catch {
      return [];
    }
  },

  async listBookableOfferings(subdomain: string): Promise<BookableOffering[]> {
    const { data, error } = await supabase.rpc('get_bookable_offerings_by_subdomain', {
      p_subdomain: subdomain,
    });
    if (error) throw error;
    return (data ?? []) as BookableOffering[];
  },

  /**
   * Slots go through the get-available-slots Edge Function, which layers Google
   * Calendar free/busy on top of the DB availability RPC when the tenant is
   * connected (fail-closed on calendar errors).
   *
   * Pass a single `date` or an inclusive `startDate`/`endDate` window (YYYY-MM-DD,
   * Asia/Jerusalem calendar dates) for the booking FullCalendar.
   */
  async getAvailableSlots(
    subdomain: string,
    offeringId: string,
    range: string | { startDate: string; endDate: string },
  ): Promise<AvailableSlot[]> {
    const body =
      typeof range === 'string'
        ? { subdomain, offering_id: offeringId, date: range }
        : {
            subdomain,
            offering_id: offeringId,
            start_date: range.startDate,
            end_date: range.endDate,
          };
    const { data, error } = await supabase.functions.invoke('get-available-slots', {
      body,
    });
    if (error) throw error;
    return ((data as { slots?: AvailableSlot[] })?.slots ?? []) as AvailableSlot[];
  },

  async createHold(params: {
    subdomain: string;
    offeringId: string;
    startsAt: string;
    endsAt: string;
    clientName: string;
    clientEmail: string;
    clientPhone?: string | null;
  }): Promise<{ hold_id: string; expires_at: string }> {
    const { data, error } = await supabase.rpc('create_scheduling_hold', {
      p_subdomain: params.subdomain,
      p_offering_id: params.offeringId,
      p_starts_at: params.startsAt,
      p_ends_at: params.endsAt,
      p_client_name: params.clientName,
      p_client_email: params.clientEmail,
      p_client_phone: params.clientPhone ?? null,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return row as { hold_id: string; expires_at: string };
  },

  async releaseHold(holdId: string): Promise<void> {
    await supabase.rpc('release_scheduling_hold', { p_hold_id: holdId });
  },

  /**
   * Email a booking's secure pay link to the client (the same email and link a class place gets
   * from Owed to you). Returns the address it went to, or null when the email could not go.
   */
  async emailPayLink(engagementId: string): Promise<string | null> {
    const { data, error } = await supabase.functions.invoke('send-admin-enrolment-link', {
      body: { engagementId },
    });
    if (error) throw error;
    const body = (data ?? {}) as { emailSent?: boolean; recipientEmail?: string | null };
    return body.emailSent ? (body.recipientEmail ?? '') || null : null;
  },

  async prepareCheckout(params: {
    subdomain: string;
    holdId: string;
    clientName: string;
    clientEmail: string;
    clientPhone?: string | null;
    /** The answer picked to the package's question. */
    answerIndex?: number | null;
  }): Promise<PrepareBookingResult> {
    const { data, error } = await supabase.functions.invoke('prepare-booking-checkout', {
      body: {
        subdomain: params.subdomain,
        hold_id: params.holdId,
        client_name: params.clientName,
        client_email: params.clientEmail,
        client_phone: params.clientPhone ?? null,
        client_language: currentClientLanguage(),
        ...(params.answerIndex != null ? { answer_index: params.answerIndex } : {}),
      },
    });
    if (error) throw error;
    return data as PrepareBookingResult;
  },
};
