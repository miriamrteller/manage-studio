/**
 * get-available-slots
 * Composes DB availability (get_available_slots RPC) with Google Calendar free/busy
 * when the tenant is connected. This is the layer where S3c "freebusy inside
 * availability" lives — a SQL function cannot make outbound HTTP calls.
 *
 * Accepts either a single `date` or an inclusive `start_date`/`end_date` range
 * (capped) so the booking calendar can load a visible window in one request.
 *
 * Israeli holidays are dropped before the RPC runs (DL-HOLIDAY-001). An explicit
 * `offering_sessions` row for a date is an admin override and re-opens that date.
 *
 * Failure policy: if the tenant is connected but free/busy fails after one retry,
 * we keep the studio's own free times (owner, 11 Nov 2026: nothing blocks booking or
 * payment). The response says `freebusy_unavailable: true`; the booked shoot is still
 * pushed to the studio's Google Calendar on payment, where any clash shows.
 */
import { handleOptions, jsonResponse, internalError } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient } from "../_shared/edge-runtime/supabase.ts";
import { availableSlots, eachIsoDate, MAX_RANGE_DAYS } from "../_shared/available-slots.ts";
import { withMonitoring } from "../_shared/monitoring.ts";

function isIsoDate(value: string): boolean {
  return eachIsoDate(value, value) !== null;
}

Deno.serve(withMonitoring("get-available-slots", async (req) => {
  const opt = handleOptions(req);
  if (opt) return opt;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let body: {
    subdomain?: string;
    offering_id?: string;
    date?: string;
    start_date?: string;
    end_date?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid body" }, 400);
  }
  if (!body.subdomain || !body.offering_id) {
    return jsonResponse({ error: "subdomain and offering_id are required" }, 400);
  }

  let dates: string[];
  if (body.date) {
    if (!isIsoDate(body.date)) {
      return jsonResponse({ error: "date must be YYYY-MM-DD" }, 400);
    }
    dates = [body.date];
  } else if (body.start_date && body.end_date) {
    const range = eachIsoDate(body.start_date, body.end_date);
    if (!range) {
      return jsonResponse(
        { error: `start_date/end_date must be YYYY-MM-DD, start ≤ end, and at most ${MAX_RANGE_DAYS} days` },
        400,
      );
    }
    dates = range;
  } else {
    return jsonResponse({ error: "date, or start_date and end_date, are required" }, 400);
  }

  const service = createServiceClient();
  try {
    return jsonResponse(
      await availableSlots(service, { subdomain: body.subdomain, offeringId: body.offering_id, dates }),
    );
  } catch (e) {
    return internalError("get-available-slots", e);
  }
}));
