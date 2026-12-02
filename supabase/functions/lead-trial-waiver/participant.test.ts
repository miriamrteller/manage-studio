import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isMinorOn, parseTrialParticipant, townOf } from "./participant.ts";

const today = new Date("2026-11-28T12:00:00Z");

Deno.test("a child with a name and a date of birth is accepted, spaces tidied", () => {
  const r = parseTrialParticipant({ who: "child", name: "  Dana   Levi ", date_of_birth: "2019-05-01" }, today);
  assertEquals(r, { ok: true, value: { who: "child", name: "Dana Levi", dateOfBirth: "2019-05-01" } });
});

Deno.test("missing or wrong fields are all named", () => {
  const r = parseTrialParticipant({ who: "someone", name: "D", date_of_birth: "2019-02-30" }, today);
  assertEquals(r, { ok: false, invalid: ["who", "name", "date_of_birth"] });
});

Deno.test("a birth date in the future is refused", () => {
  const r = parseTrialParticipant({ who: "self", name: "Ada", date_of_birth: "2027-01-01" }, today);
  assertEquals(r, { ok: false, invalid: ["date_of_birth"] });
});

Deno.test("under 18 until the 18th birthday", () => {
  assertEquals(isMinorOn("2008-11-29", today), true);
  assertEquals(isMinorOn("2008-11-28", today), false);
  assertEquals(isMinorOn("1990-01-01", today), false);
});

Deno.test("the studio's town is the last part of its address", () => {
  assertEquals(townOf("Abarbanel 23, top floor, Rechavia, Jerusalem"), "Jerusalem");
  assertEquals(townOf("אברבנאל 23, קומה עליונה, רחביה, ירושלים"), "ירושלים");
  assertEquals(townOf(""), null);
  assertEquals(townOf(null), null);
});
