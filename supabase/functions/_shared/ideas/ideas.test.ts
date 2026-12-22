import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildingEmail, declinedEmail, finalPlanEmail, liveEmail, ownerDecideEmail, planEmail, receivedEmail } from "./copy.ts";
import { type ModelPlan, parsePlan, submissionSchema } from "./plan.ts";
import { plannerKeyOk } from "./planner-key.ts";
import { ideaFlowOn, isEarlyTenant, releaseForIdea } from "./flow.ts";

const plan: ModelPlan = {
  what: "Parents see how many classes are left on their class card.",
  where: "Parent portal home page, and each pupil's page for you.",
  todo: "Nothing. It uses the class cards you already have.",
  fits: ["dance"],
  sensible: true,
  breaking: false,
  breaking_note: "",
  recommend: "build",
  reason: "Every studio selling class cards gets fewer questions.",
  decline_line: "It doesn't fit what we're building right now.",
};

Deno.test("plan: a good answer is kept; unknown kinds of business are dropped", () => {
  const parsed = parsePlan({ ...plan, fits: ["dance", "made_up", "dance"] }, ["dance", "photography"]);
  assertEquals(parsed?.fits, ["dance"]);
  assertEquals(parsed?.what, plan.what);
});

Deno.test("plan: a broken plan or missing lines give null, so nothing is stored or emailed", () => {
  assertEquals(parsePlan("not a plan", ["dance"]), null);
  assertEquals(parsePlan({ ...plan, what: "" }, ["dance"]), null);
});

Deno.test("plan: a breaking note is kept only when it is breaking", () => {
  const parsed = parsePlan({ ...plan, breaking_note: "x" }, ["dance"]);
  assertEquals(parsed?.breaking_note, "");
});

Deno.test("plan: the hand-over needs an idea id, a plan and the full plan", () => {
  const ok = submissionSchema.safeParse({ id: "11111111-1111-4111-8111-111111111111", plan, full_plan: "# Plan" });
  assert(ok.success);
  assert(!submissionSchema.safeParse({ id: "x", plan, full_plan: "# Plan" }).success);
  assert(!submissionSchema.safeParse({ id: "11111111-1111-4111-8111-111111111111", plan, full_plan: "" }).success);
});

Deno.test("plan: studio lines are one line each; the extra checks default to empty", () => {
  assertEquals(parsePlan({ ...plan, what: "two\nlines" }, ["dance"]), null);
  const parsed = parsePlan(plan, ["dance"]);
  assertEquals(parsed?.already, "");
  assertEquals(parsePlan({ ...plan, already: "Diary > Booking settings" }, ["dance"])?.already, "Diary > Booking settings");
});

Deno.test("planner key: only the right key, in either header", async () => {
  const key = "ipk_test";
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const req = (h: Record<string, string>) => new Request("https://x.example", { method: "POST", headers: h });
  assert(await plannerKeyOk(req({ "x-idea-plan-key": key }), hash));
  assert(await plannerKeyOk(req({ authorization: `Bearer ${key}` }), hash));
  assert(!(await plannerKeyOk(req({ "x-idea-plan-key": "ipk_wrong" }), hash)));
  assert(!(await plannerKeyOk(req({}), hash)));
});

Deno.test("emails: we got your idea, with a link to it (EN and HE)", () => {
  const en = receivedEmail({ language: "en", pageUrl: "https://s.example/admin/ideas/1" });
  assertEquals(en.subject, "We got your idea");
  assertStringIncludes(en.html, "within a day");
  assertStringIncludes(en.html, 'href="https://s.example/admin/ideas/1"');
  const he = receivedEmail({ language: "he", pageUrl: "https://s.example/admin/ideas/1" });
  assertStringIncludes(he.html, 'dir="rtl"');
  assertStringIncludes(he.html, "תוך יום");
});

Deno.test("emails: plan email has both buttons, the yes link and the approval note (EN and HE)", () => {
  const en = planEmail({ language: "en", plan, round: 0, pageUrl: "https://s.example/admin/ideas/1" });
  assertEquals(en.subject, "Your idea: is this what you meant?");
  assertStringIncludes(en.html, 'href="https://s.example/admin/ideas/1?answer=yes"');
  assertStringIncludes(en.html, "Yes, that&#39;s it");
  assertStringIncludes(en.html, "Suggest changes");
  assertStringIncludes(en.html, "Next, OpalSwift decides whether to build it.");
  const he = planEmail({ language: "he", plan, round: 1, pageUrl: "https://s.example/admin/ideas/1" });
  assertEquals(he.subject, "הרעיון שלך: התוכנית המעודכנת");
  assertStringIncludes(he.html, 'dir="rtl"');
  assertStringIncludes(he.html, "כן, בדיוק");
});

Deno.test("emails: studio text is escaped", () => {
  const e = planEmail({ language: "en", plan: { ...plan, what: "<script>x</script>" }, round: 0, pageUrl: "https://s.example/a" });
  assert(!e.html.includes("<script>"));
});

Deno.test("emails: final, building, declined with her line, live", () => {
  assertStringIncludes(finalPlanEmail({ language: "en", plan }).html, "OpalSwift now decides");
  assertEquals(buildingEmail("he").subject, "הרעיון שלך: אנחנו בונים אותו");
  assertStringIncludes(declinedEmail("en", "Maybe next year.").html, "Maybe next year.");
  const live = liveEmail({ language: "en", plan, url: "https://s.example/admin" });
  assertEquals(live.subject, "Your idea is now in OpalSwift");
  assertStringIncludes(live.html, "Take a look");
});

Deno.test("emails: the owner sees who it helps, breaking, recommendation and the studio's changes", () => {
  const e = ownerDecideEmail({
    studioName: "Studio",
    idea: "Show cards left",
    plan: { ...plan, breaking: true, breaking_note: "Moves the card box.", fit_counts: [{ skin: "dance", name: "Dance studio", studios: 6 }] },
    changes: ["Also on receipts"],
    url: "https://hq.example/platform/feedback",
  });
  assertEquals(e.subject, "Idea to decide: Studio");
  assertStringIncludes(e.html, "Dance studio (6 studios)");
  assertStringIncludes(e.html, "YES. Moves the card box.");
  assertStringIncludes(e.html, "Recommended: Build it.");
  assertStringIncludes(e.html, "Also on receipts");
  assertStringIncludes(e.html, "The full plan is on Platform &gt; Feedback.");
  const withChecks = ownerDecideEmail({
    studioName: "Studio", idea: "x", plan: { ...plan, already: "Diary settings", part_of: "Class cards", concerns: "" }, changes: [], url: "https://hq.example",
  });
  assertStringIncludes(withChecks.html, "Already in OpalSwift: Diary settings");
  assertStringIncludes(withChecks.html, "Part of: Class cards");
  assert(!withChecks.html.includes("Concerns:"));
});

Deno.test("flow: early studios and HQ get the idea flow on its day; others on the 1st", () => {
  assert(isEarlyTenant({ subdomain: "HQ" }));
  assert(isEarlyTenant({ early_features: true, subdomain: "x" }));
  assert(!isEarlyTenant({ early_features: false, subdomain: "x" }));
  assert(ideaFlowOn({ subdomain: "hq" }, "2026-12-21"));
  assert(!ideaFlowOn({ subdomain: "x" }, "2026-12-31"));
  assert(ideaFlowOn({ subdomain: "x" }, "2027-01-01"));
});

Deno.test("flow: a release names the idea it was built from", () => {
  const releases = [{ id: "a", liveOn: "2027-01-05", idea: "11111111-1111-4111-8111-111111111111" }];
  assertEquals(releaseForIdea("11111111-1111-4111-8111-111111111111", releases)?.id, "a");
  assertEquals(releaseForIdea("other", releases), null);
});
