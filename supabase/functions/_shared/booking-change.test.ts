import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { bookingChangedStudioEmail, bookingMovedClientEmail, bookingWhen } from "./booking-change.ts";
import { clientCanChangeBooking, movedEndsAt } from "./email-dist/bookingChange.js";

const START = "2027-01-05T08:00:00.000Z"; // 10:00 in Israel
const END = "2027-01-05T09:00:00.000Z";

Deno.test("bookingWhen shows the studio's time", () => {
  assertStringIncludes(bookingWhen(START, END, "en"), "10:00–11:00");
  assertStringIncludes(bookingWhen(START, END, "en"), "January");
});

Deno.test("client email: new and old time, studio's own words replace the closing line", () => {
  const email = bookingMovedClientEmail({
    lang: "en",
    clientName: "Sam Lee",
    service: "Facial",
    studio: "Glow",
    oldWhen: "old",
    newWhen: "new",
    location: null,
    words: { message: { en: "See you soon!", he: "" }, signoff: { en: "", he: "" } },
  });
  assertEquals(email.subject, "New time: Facial");
  assertStringIncludes(email.body, "Hi Sam,");
  assertStringIncludes(email.body, "New time: new");
  assertStringIncludes(email.body, "Instead of: old");
  assertStringIncludes(email.body, "See you soon!");
  assert(!email.body.includes("Any questions?"));
});

Deno.test("client email in Hebrew keeps the standard closing line without own words", () => {
  const email = bookingMovedClientEmail({
    lang: "he", clientName: null, service: null, studio: "Glow", oldWhen: "a", newWhen: "b", location: null,
  });
  assertStringIncludes(email.body, "שלום,");
  assertStringIncludes(email.body, "יש שאלות?");
});

Deno.test("studio note for a client cancel says the payment did not change", () => {
  const email = bookingChangedStudioEmail({ lang: "en", action: "cancelled", clientName: "Sam", service: "Facial", oldWhen: "x" });
  assertEquals(email.subject, "Sam cancelled a booking");
  assertStringIncludes(email.body, "payment has not changed");
});

Deno.test("client may change only before the late-cancel time", () => {
  const now = new Date(START).getTime();
  assertEquals(clientCanChangeBooking({ status: "active", startsAt: START, lateCancelHours: 24, nowMs: now - 25 * 3600_000 }), "ok");
  assertEquals(clientCanChangeBooking({ status: "active", startsAt: START, lateCancelHours: 24, nowMs: now - 23 * 3600_000 }), "too_late");
  assertEquals(clientCanChangeBooking({ status: "cancelled", startsAt: START, lateCancelHours: 24, nowMs: 0 }), "not_changeable");
});

Deno.test("a move keeps the booking's length", () => {
  assertEquals(movedEndsAt(START, END, "2027-01-06T10:00:00.000Z"), "2027-01-06T11:00:00.000Z");
});
