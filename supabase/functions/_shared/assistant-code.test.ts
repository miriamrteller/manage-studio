import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildCodePrompt,
  buildCodeUserContent,
  type CodePiece,
  findCodePieces,
  mayLookFurther,
  openablePages,
  parseCodeReply,
  resolveGates,
  unpackCodeIndex,
} from "./assistant-code.ts";
import type { FoundPage, GateOpen } from "./app-pages.ts";

const ALL_CLOSED: GateOpen = () => false;
const ALL_OPEN: GateOpen = () => true;

const PIECES: CodePiece[] = [
  {
    part: "Payment provider choice",
    pages: ["/admin/settings"],
    code: 'radio("ypay") {"By card online, through my own YPay account"} {"By card online, through Takbull"} {"Coming soon"} ⟦release:x|"New card way"⟧',
    he: "כרטיס אשראי דרך Takbull בקרוב",
  },
  { part: "Class list", pages: ["/admin/classes"], code: '{"Add class"} {"Term"}', he: "הוספת שיעור" },
  { part: "Invoice settings", pages: ["/admin/settings"], code: '{"Receipts and invoices"} {"Card"}', he: "קבלות" },
];
const settingsPage: FoundPage = { path: "/admin/settings", label: "Settings", kind: "admin", parts: [] };

async function pack(pieces: CodePiece[]): Promise<string> {
  const stream = new Blob([JSON.stringify(pieces)]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return btoa(String.fromCharCode(...bytes));
}

Deno.test("the index unpacks, and is empty when it wasn't built", async () => {
  assertEquals(await unpackCodeIndex(""), []);
  assertEquals(await unpackCodeIndex(await pack(PIECES)), PIECES);
});

Deno.test("the payments question finds the payment choice first, in English and Hebrew", () => {
  const en = findCodePieces("What other payment integrations can I connect, like Takbull?", PIECES, [settingsPage], ALL_CLOSED);
  assertEquals(en[0].part, "Payment provider choice");
  assert(en[0].code.includes("Takbull") && en[0].code.includes("Coming soon"));
  const he = findCodePieces("אפשר לחבר Takbull לתשלום בכרטיס אשראי?", PIECES, [], ALL_CLOSED);
  assertEquals(he[0].part, "Payment provider choice");
});

Deno.test("nothing found: no pieces, so nothing is sent", () => {
  assertEquals(findCodePieces("zebra quantum", PIECES, [], ALL_CLOSED), []);
  assertEquals(findCodePieces("", PIECES, [], ALL_CLOSED), []);
});

Deno.test("wording this studio can't see is marked, never sent as words", () => {
  const closed = findCodePieces("Takbull", PIECES, [], ALL_CLOSED)[0].code;
  assert(!closed.includes("New card way") && closed.includes("[not shown to this studio]"));
  assert(resolveGates('⟦release:x|New card way⟧', ALL_OPEN).includes("New card way"));
  // A mark cut open never lets its words through, even when the studio has it.
  assertEquals(resolveGates('a ⟦release:x|New card', ALL_OPEN), 'a "[not shown to this studio]"');
});

Deno.test("the prompt and what is sent carry no studio data, only the question and app code", () => {
  const content = buildCodeUserContent("How do I take card payments?", PIECES.slice(0, 1));
  assert(content.includes("<question>\nHow do I take card payments?\n</question>"));
  assert(buildCodePrompt("en").includes("Never show code"));
  assert(buildCodePrompt("he").includes("Hebrew"));
});

Deno.test("an answer is shown only when found, never when it looks like code", () => {
  const pages = openablePages(PIECES);
  const ok = parseCodeReply(JSON.stringify({ found: true, answer: "Open Settings › Online payments and choose YPay.", open_page: "/admin/settings" }), pages);
  assertEquals(ok?.source, "code");
  assertEquals(ok?.openPage, "/admin/settings");
  assertEquals(parseCodeReply(JSON.stringify({ found: false, answer: "", open_page: "" }), pages), null);
  assertEquals(parseCodeReply(JSON.stringify({ found: true, answer: "Set const provider = 'ypay';", open_page: "" }), pages), null);
  assertEquals(parseCodeReply(JSON.stringify({ found: true, answer: "See PaymentProviderChoice.tsx", open_page: "" }), pages), null);
  assertEquals(parseCodeReply("not json", pages), null);
  // A page that wasn't sent can't be opened.
  assertEquals(parseCodeReply(JSON.stringify({ found: true, answer: "Open Settings.", open_page: "/admin/secret" }), pages)?.openPage, null);
});

Deno.test("look further only straight after this person's own unanswered question, and once", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  const ask = (action: string, minutesAgo: number, unknown: boolean, id = "q1") => ({
    id,
    action,
    created_at: new Date(now.getTime() - minutesAgo * 60_000).toISOString(),
    after_state: { unknown },
  });
  assert(mayLookFurther(ask("assistant_question", 1, true), "assistant_question", "q1", now));
  assert(!mayLookFurther(null, "assistant_question", "q1", now));
  assert(!mayLookFurther(ask("assistant_question", 1, false), "assistant_question", "q1", now));
  assert(!mayLookFurther(ask("assistant_question", 11, true), "assistant_question", "q1", now));
  // Tied to the question that went unanswered: not an earlier one.
  assert(!mayLookFurther(ask("assistant_question", 1, true, "q2"), "assistant_question", "q1", now));
  // A second press: the latest row is the look itself.
  assert(!mayLookFurther(ask("assistant_code_look", 0, true), "assistant_question", "q1", now));
});
