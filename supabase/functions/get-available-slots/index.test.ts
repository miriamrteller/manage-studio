/**
 * DL-HOLIDAY-001 — Deno-side checks for the get-available-slots holiday filter.
 * Spec test IDs T-20, T-21, T-22.
 *
 * Run: deno test --allow-net supabase/functions/get-available-slots/index.test.ts
 * (apps/web/src/__tests__/holiday-slot-filter.test.ts covers the same rules in Vitest;
 * this file runs them through the email-dist bundle under real Deno + npm: resolution,
 * the cheapest check that the bundle's `@hebcal/core` import works in the edge runtime.)
 *
 * T-22 note: the end-to-end override path (offering_sessions row → date stays bookable →
 * RPC returns slots) needs a linked Supabase environment and is therefore a HITL gate.
 * The pure override logic is fully covered here via `filterHolidayDates`.
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { filterHolidayDates, isHolidayIsoDate } from "../_shared/email-dist/lib/holidays.js";

// T-20: Rosh Hashana 5786 → no slots for that date.
Deno.test("T-20 Rosh Hashana (2025-09-23) is filtered out", () => {
  assertEquals(isHolidayIsoDate("2025-09-23"), true);
  assertEquals(filterHolidayDates(["2025-09-23"], []), []);
});

// T-21: a regular day keeps its slots.
Deno.test("T-21 a regular day (2024-11-15) is kept", () => {
  assertEquals(isHolidayIsoDate("2024-11-15"), false);
  assertEquals(filterHolidayDates(["2024-11-15"], []), ["2024-11-15"]);
});

// T-22: an explicit offering_sessions row overrides the holiday filter.
Deno.test("T-22 explicit offering_session on Chanukah keeps the date bookable", () => {
  const dates = ["2024-12-27", "2024-12-28", "2024-12-29"];
  assertEquals(filterHolidayDates(dates, ["2024-12-28"]), ["2024-12-28"]);
  assertEquals(filterHolidayDates(dates, []), []);
});

Deno.test("Yom Kippur 5786 (2025-10-02) is a holiday, the day after is not", () => {
  assertEquals(isHolidayIsoDate("2025-10-02"), true);
  assertEquals(isHolidayIsoDate("2025-10-03"), false);
});
