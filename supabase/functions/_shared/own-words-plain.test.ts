import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildClientDeliveredEmail, buildClientShopLinkEmail } from "./photo-shop/email-copy.ts";
import { trialEmail, type TrialEmailInput } from "./trial-reminders.ts";
import { classMoveEmail, type MoveClass } from "./class-move.ts";

const words = (en: string, he: string, sen = "", she = "") => ({ message: { en, he }, signoff: { en: sen, he: she } });

Deno.test("shop link: own words replace the opening; link and days stay; no words = unchanged", () => {
  const base = { language: "en" as const, studioName: "Lens", url: "https://app.example.test/s/1", days: 30 };
  const plain = buildClientShopLinkEmail(base);
  assertEquals(buildClientShopLinkEmail({ ...base, words: { message: "", signoff: "" } }), plain);
  const own = buildClientShopLinkEmail({ ...base, words: { message: "They came out lovely!", signoff: "Sara" } });
  assert(!own.body.includes("Your photos from your shoot"));
  for (const kept of ["They came out lovely!", "https://app.example.test/s/1", "30 days"]) assertStringIncludes(own.body, kept);
  assert(own.body.trimEnd().endsWith("Sara"));
});

Deno.test("photos delivered: own words replace the opening; both links stay", () => {
  const base = {
    language: "he" as const,
    studioName: "Lens",
    photoCount: 3,
    downloadUrl: "https://dl.example.test/x",
    portalUrl: "https://app.example.test/dashboard/portal",
  };
  const own = buildClientDeliveredEmail({ ...base, words: { message: "תודה על ההזמנה!", signoff: "" } });
  assert(!own.body.includes("שלח/ה"));
  for (const kept of ["תודה על ההזמנה!", base.downloadUrl, base.portalUrl]) assertStringIncludes(own.body, kept);
});

const trial: TrialEmailInput = {
  parentName: "Dana Cohen",
  childName: "Noa",
  className: "Grades 3-5",
  date: "2027-01-06",
  startTime: "17:15",
  endTime: "18:00",
  location: "Main hall",
  wearEn: "Leotard",
  wearHe: "בגד גוף",
  studio: "Bella",
  signLink: "https://app.example.test/trial/1",
  isToday: false,
};

Deno.test("trial offer: own words in both languages; class, sign link and details stay locked", () => {
  const plain = trialEmail(trial, "morning");
  assertEquals(trialEmail({ ...trial, words: words("", "") }, "morning"), plain);
  const own = trialEmail({ ...trial, words: words("So glad you're coming!", "שמחים שאתם מגיעים!", "See you soon", "נתראה") }, "morning");
  for (const kept of ["So glad you're coming!", "שמחים שאתם מגיעים!", "Grades 3-5", trial.signLink!, "Main hall", "Leotard", "See you soon", "נתראה"]) {
    assertStringIncludes(own.body, kept);
  }
  assert(!own.body.includes("One quick step left"));
  assertEquals(own.subject, plain.subject);
});

const cls = (name: string): MoveClass => ({ name, day_of_week: 2, start_time: "17:00", location: null });

Deno.test("move students: own words replace 'Any questions?'; classes and payments line stay", () => {
  const input = { parentName: "Dana", studentName: "Noa", from: cls("Ballet 1"), to: cls("Ballet 2"), studio: "Bella" };
  const own = classMoveEmail({ ...input, words: words("Noa will love it.", "נועה תאהב את זה.", "Miss Sara", "המורה שרה") });
  assert(!own.body.includes("Any questions?"));
  for (const kept of ["Noa will love it.", "נועה תאהב את זה.", "Ballet 2", "Payments stay as they are.", "Miss Sara", "המורה שרה"]) {
    assertStringIncludes(own.body, kept);
  }
  assertEquals(classMoveEmail({ ...input, words: words("", "") }), classMoveEmail(input));
});
