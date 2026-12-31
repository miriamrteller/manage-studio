import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildSystemPrompt,
  buildUserContent,
  FILED_PREFIX,
  filedReason,
  guideIdsFor,
  parseReply,
  lookupsOffered,
  personNumbersIn,
  replyJsonSchema,
  requestSchema,
  startOfUtcDay,
} from "./assistant.ts";
import { studioWordsOf } from "./email-dist/config/studio-words.js";
import { STUDIO_LOOKUPS } from "./email-dist/studioLookups.js";

const ids = guideIdsFor("en", "photographer");
const emptyPrefill = {
  kind: "none", client_name: "", client_email: "", client_phone: "", package_name: "",
  date: "", time: "", location: "", name: "", price: "", duration_hours: "",
};
const reply = (over: Record<string, unknown>) =>
  JSON.stringify({ answer: "Open Shoots.", guide_ids: [], show_me: "", unknown: false, unknown_reason: "", prefill: emptyPrefill, ...over });

Deno.test("English and Hebrew have the same guides", () => {
  assertEquals(guideIdsFor("he", "photographer").sort(), [...ids].sort());
  assert(ids.includes("new_shoot"));
  assertEquals(guideIdsFor("he", "dance-studio").sort(), guideIdsFor("en", "dance-studio").sort());
});

Deno.test("each kind of business gets only its own guides", () => {
  const dance = guideIdsFor("en", "dance-studio");
  assert(dance.includes("new_class"));
  assert(!dance.includes("new_shoot"));
  assert(!ids.includes("new_class"));
  assert(dance.includes("business_details") && ids.includes("business_details"));
  // Excel sheets, card payments, the receipt language and asking about your records are for every kind of business.
  assertEquals(guideIdsFor("en", "generic"), ["import", "card_account", "card_payments", "receipt_language", "ask_about_studio"]);
  // Every kind of business is answered: one with no guides answers from the app pages.
  assert(buildSystemPrompt("en", "a-new-kind").includes("No guides for this kind of business yet"));
  const noGuides = replyJsonSchema([]) as { properties: { guide_ids: { items: { enum: string[] } } } };
  assertEquals(noGuides.properties.guide_ids.items.enum, [""]);
  assertEquals(parseReply(JSON.stringify({ answer: "Open Clients.", guide_ids: [""], show_me: "", open_page: "", unknown: false, unknown_reason: "", prefill: { kind: "none", client_name: "", client_email: "", client_phone: "", package_name: "", date: "", time: "", location: "", name: "", price: "", duration_hours: "" } }), [], "generic")?.guideIds, []);
  const prompt = buildSystemPrompt("en", "dance-studio");
  assert(prompt.includes('<guide id="new_class">'));
  assert(!prompt.includes('<guide id="new_shoot">'));
  assert(prompt.includes("classes and activities (dance, art, music, sport and more"));
});

Deno.test("guides and pages say what the studio calls its work", () => {
  const words = studioWordsOf({ skin: "photographer", labels: { words: { project: { word: "events" } } } });
  const prompt = buildSystemPrompt("en", "photographer", false, STUDIO_LOOKUPS, words);
  assert(prompt.includes("how long the event takes"));
  assert(buildSystemPrompt("en", "photographer").includes("how long the shoot takes"));
  assert(!/%[a-z_]*(project|appointment)/i.test(prompt));
});

Deno.test("no form filling for a dance studio", () => {
  const raw = reply({ prefill: { ...emptyPrefill, kind: "package", name: "Ballet" } });
  assertEquals(parseReply(raw, guideIdsFor("en", "dance-studio"), "dance-studio")?.prefill, null);
});

Deno.test("the system prompt carries every guide and the read-only rule", () => {
  const prompt = buildSystemPrompt("en", "photographer");
  for (const id of ids) assert(prompt.includes(`<guide id="${id}">`), id);
  assert(prompt.includes("You can only read and explain"));
  assert(buildSystemPrompt("he", "photographer").includes("Hebrew"));
});

Deno.test("the question is wrapped, the page is only a path", () => {
  assertEquals(buildUserContent("Hi", "/admin/projects"), "The person is on the page /admin/projects.\n<question>\nHi\n</question>");
  assertEquals(buildUserContent("Hi", null), "<question>\nHi\n</question>");
});

Deno.test("the schema only allows known guides", () => {
  const schema = replyJsonSchema(ids) as { properties: { show_me: { enum: string[] } } };
  assertEquals(schema.properties.show_me.enum, ["", ...ids]);
});

Deno.test("requests: routes must be plain paths, questions are bounded", () => {
  assert(requestSchema.safeParse({ question: "How?", route: "/admin/projects" }).success);
  assert(!requestSchema.safeParse({ question: "How?", route: "javascript:alert(1)" }).success);
  assert(!requestSchema.safeParse({ question: "" }).success);
  assert(!requestSchema.safeParse({ question: "x".repeat(1001) }).success);
  assertEquals(requestSchema.parse({ question: "Hi" }).language, "en");
});

Deno.test("unknown guide ids and a bad tour are dropped", () => {
  const r = parseReply(reply({ guide_ids: ["new_shoot", "made_up", "new_shoot"], show_me: "made_up" }), ids);
  assertEquals(r?.guideIds, ["new_shoot"]);
  assertEquals(r?.showMe, null);
});

Deno.test("a new shoot prefill keeps only well-formed values", () => {
  const r = parseReply(reply({
    show_me: "new_shoot",
    prefill: { ...emptyPrefill, kind: "new_shoot", client_name: "Dana", client_email: "not an email", date: "2026-12-05", time: "", package_name: "Family" },
  }), ids);
  assertEquals(r?.showMe, "new_shoot");
  assertEquals(r?.prefill, {
    kind: "new_shoot", clientName: "Dana", clientEmail: undefined, clientPhone: undefined,
    packageName: "Family", startsAt: "2026-12-05T10:00", location: undefined,
  });
});

Deno.test("a package prefill needs a number for the price", () => {
  const r = parseReply(reply({ prefill: { ...emptyPrefill, kind: "package", name: "Mini", price: "₪500", duration_hours: "1.5" } }), ids);
  assertEquals(r?.prefill, { kind: "package", name: "Mini", price: undefined, durationHours: "1.5" });
});

Deno.test("unknown answers carry their reason and nothing to act on", () => {
  const gap = parseReply(reply({ unknown: true, unknown_reason: "missing_guide", guide_ids: ["quotes"], show_me: "quotes" }), ids);
  assertEquals(gap?.unknownReason, "missing_guide");
  assertEquals(gap?.guideIds, []);
  assertEquals(gap?.showMe, null);
  const off = parseReply(reply({ unknown: true, unknown_reason: "off_topic" }), ids);
  assertEquals(off?.unknownReason, "off_topic");
  // unknown without a reason counts as a missing guide, so it is not silently lost
  assertEquals(parseReply(reply({ unknown: true }), ids)?.unknownReason, "missing_guide");
  assertEquals(parseReply(reply({}), ids)?.unknownReason, null);
});

Deno.test("unusable model output gives null", () => {
  assertEquals(parseReply("not json", ids), null);
  assertEquals(parseReply(JSON.stringify({ answer: "" }), ids), null);
});

Deno.test("the day starts at midnight UTC", () => {
  assertEquals(startOfUtcDay(new Date("2026-11-24T19:30:00Z")), "2026-11-24T00:00:00.000Z");
});

Deno.test("a page to open must be one of the pages sent with the question", () => {
  const pages = ["/admin/classes/seasons"];
  assertEquals(parseReply(reply({ open_page: "/admin/classes/seasons" }), ids, "photographer", pages)?.openPage, "/admin/classes/seasons");
  assertEquals(parseReply(reply({ open_page: "/admin/secret" }), ids, "photographer", pages)?.openPage, null);
  assertEquals(parseReply(reply({ open_page: "/admin/classes/seasons", unknown: true, unknown_reason: "missing_guide" }), ids, "photographer", pages)?.openPage, null);
  // An older reply without the field still parses.
  assertEquals(parseReply(reply({}), ids)?.openPage, null);
});

Deno.test("the pages found go before the question", () => {
  const text = buildUserContent("Where?", null, [
    { path: "/admin/classes/seasons", label: "Seasons", kind: "admin", parts: [{ part: "Terms page", words: ["Season Name", "Start Date"] }] },
    { path: "/enrol", label: "Clients' page (/enrol)", kind: "client", parts: [{ part: "Waiver step", words: ["Sign"] }] },
  ]);
  assert(text.startsWith("Pages of this studio's app"));
  assert(text.includes('<page path="/admin/classes/seasons" name="Seasons" for="admin">\nTerms page: Season Name | Start Date\n</page>'));
  assert(text.includes('<page path="/enrol" name="Clients\' page (/enrol)" for="clients">\nWaiver step: Sign\n</page>'));
  assert(text.endsWith("<question>\nWhere?\n</question>"));
});

// Bug (16 Dec 2026): a Hebrew answer was cut off at the length cap, the studio saw an
// error, and the question was not filed, so it was lost.
Deno.test("bug 16 Dec: a question whose answer didn't come through is filed, never lost", () => {
  assertEquals(filedReason(null, "max_tokens"), "no_answer");
  assertEquals(filedReason(null, "end_turn"), "no_answer", "unreadable reply");
  assertEquals(filedReason(null, "refusal"), null, "off-topic or abusive");
  const missing = parseReply(reply({ unknown: true, unknown_reason: "missing_guide" }), ids);
  assertEquals(filedReason(missing, "end_turn"), "missing_guide");
  const offTopic = parseReply(reply({ unknown: true, unknown_reason: "off_topic" }), ids);
  assertEquals(filedReason(offTopic, "end_turn"), null);
  const answered = parseReply(reply({}), ids);
  assertEquals(filedReason(answered, "end_turn"), null);
  assert(FILED_PREFIX.no_answer !== FILED_PREFIX.missing_guide, "the inbox shows why");
});


// "Ask OpalSwift about your studio" (owner yes, 24 Dec 2026): the model only picks a lookup.
const lookupReply = (lookup: Record<string, unknown>, over: Record<string, unknown> = {}) =>
  reply({ answer: "", open_page: "", lookup: { kind: "none", person: 0, period: "this_month", ...lookup }, ...over });

Deno.test("studio data: a lookup comes back without any text the model wrote", () => {
  const r = parseReply(lookupReply({ kind: "person_money", person: 1 }, { answer: "Maya paid ₪350" }), ids, "photographer", [], [1]);
  assertEquals(r?.lookup, { kind: "person_money", person: 1, period: "this_month" });
  assertEquals(r?.answer, "");
});

Deno.test("studio data: a person number not in the question is dropped, so the app asks who", () => {
  const r = parseReply(lookupReply({ kind: "contact", person: 7 }), ids, "photographer", [], [1]);
  assertEquals(r?.lookup, { kind: "contact", person: null, period: "this_month" });
  const all = parseReply(lookupReply({ kind: "who_owes", person: 1 }), ids, "photographer", [], [1]);
  assertEquals(all?.lookup?.person, null);
});

Deno.test("studio data: lookups are ignored when the switch is off", () => {
  const r = parseReply(lookupReply({ kind: "who_owes" }, { answer: "Open Owed to you." }), ids, "photographer", [], null);
  assertEquals(r?.lookup, null);
  assertEquals(r?.answer, "Open Owed to you.");
  assert(!JSON.stringify(replyJsonSchema(ids)).includes("lookup"));
  assert(JSON.stringify(replyJsonSchema(ids, true)).includes("person_money"));
});

Deno.test("studio data: no lookup yet is filed with its own prefix", () => {
  const r = parseReply(lookupReply({}, { answer: "I can't look that up yet.", unknown: true, unknown_reason: "no_lookup" }), ids, "photographer", [], []);
  assertEquals(r?.unknownReason, "no_lookup");
  assertEquals(filedReason(r, "end_turn"), "no_lookup");
  assertEquals(FILED_PREFIX.no_lookup, "[Ask OpalSwift: no lookup yet] ");
  // Off: the same reply is a missing guide, as before.
  assertEquals(parseReply(lookupReply({}, { answer: "x", unknown: true, unknown_reason: "no_lookup" }), ids, "photographer", [], null)?.unknownReason, "missing_guide");
});

Deno.test("studio data: person numbers are read from the question and the chat", () => {
  assertEquals(personNumbersIn("Did [person 1] pay? And [person 2]? [person 1]"), [1, 2]);
  assertEquals(personNumbersIn("Who owes me?"), []);
});

Deno.test("studio data: the rules are in the prompt only when it is on", () => {
  assert(buildSystemPrompt("en", "photographer", true).includes("[person 1]"));
  assert(!buildSystemPrompt("en", "photographer").includes("Lookups:"));
});

Deno.test("studio data, step 2: a class lookup keeps the words that name the class, others don't", () => {
  const r = parseReply(lookupReply({ kind: "class_register", about: "  Tuesday   ballet " }), ids, "dance-studio", [], []);
  assertEquals(r?.lookup, { kind: "class_register", person: null, period: "this_month", about: "Tuesday ballet" });
  const other = parseReply(lookupReply({ kind: "booked", period: "tomorrow", about: "ballet" }), ids, "dance-studio", [], []);
  assertEquals(other?.lookup, { kind: "booked", person: null, period: "tomorrow" });
});

Deno.test("studio data, step 2: only the lookups that fit the studio are offered and kept", () => {
  const classesOnly = lookupsOffered(["class_register", "who_owes", "made_up"]);
  assertEquals(classesOnly, ["who_owes", "class_register"]);
  assertEquals(lookupsOffered(undefined).length, STUDIO_LOOKUPS.length);
  const schema = JSON.stringify(replyJsonSchema(ids, true, classesOnly));
  assert(schema.includes("class_register") && !schema.includes("quotes_waiting"));
  // A lookup the studio wasn't offered is dropped.
  assertEquals(parseReply(lookupReply({ kind: "quotes_waiting" }, { answer: "x" }), ids, "dance-studio", [], [], classesOnly)?.lookup, null);
  const prompt = buildSystemPrompt("en", "dance-studio", true, classesOnly);
  assert(prompt.includes('"class_register"') && !prompt.includes('"quotes_waiting"'));
});
