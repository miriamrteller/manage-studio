import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { APP_PAGES, SKIN_WORDING } from "./app-map.ts";
import { findPages, gatesFor, matches, menuSchema, pagesFor, pagesText, questionWords, searchable, wordForms } from "./app-pages.ts";
import { studioWordsOf } from "./email-dist/config/studio-words.js";
import { RELEASES } from "./email-dist/releases.js";

const danceMenu = [
  { path: "/admin", label: "Home" },
  { path: "/admin/people", label: "Students" },
  { path: "/admin/classes", label: "Classes" },
  { path: "/admin/classes/seasons", label: "Classes › Seasons" },
  { path: "/admin/classes/teachers", label: "Classes › Teachers" },
  { path: "/admin/finance/payments", label: "Finance › Payments" },
  { path: "/admin/settings", label: "Settings › Branding" },
  { path: "/admin/settings?tab=security", label: "Settings › Security" },
  { path: "/admin/settings?tab=legal", label: "Settings › Legal documents" },
];

Deno.test("the app map has every kind of page, its parts, in both languages", () => {
  assert(APP_PAGES["/admin/people"], "admin page");
  assert(APP_PAGES["/admin/settings?tab=legal"], "settings tab");
  assertEquals(APP_PAGES["/teach"]?.kind, "teacher");
  assertEquals(APP_PAGES["/enrol"]?.kind, "client");
  assertEquals(APP_PAGES["/admin/help"], undefined, "the guides themselves");
  assert(!Object.keys(APP_PAGES).some((path) => path.startsWith("/platform")), "platform pages are not a studio's");
  for (const [path, page] of Object.entries(APP_PAGES)) {
    assertEquals(path.startsWith("/admin"), page.kind === "admin", path);
    assert(page.parts.length > 0, path);
    for (const part of page.parts) assert(part.part && part.en.length > 0 && part.he.length > 0, `${path} ${part.part}`);
  }
  const seasons = APP_PAGES["/admin/classes/seasons"].parts.flatMap((p) => p.en);
  assert(seasons.includes("Season name"));
  // A dialog used on many pages is now in the map, marked shared.
  assert(Object.values(APP_PAGES).some((page) => page.parts.some((p) => p.shared)));
  assert(SKIN_WORDING.photographer && SKIN_WORDING["dance-studio"]);
  assertEquals(SKIN_WORDING.generic, undefined);
});

Deno.test("word forms: plurals and Hebrew prefixes", () => {
  assert(wordForms("classes").includes("class"));
  assert(wordForms("והשיעורים").includes("שיעורימ"));
  const finds = (text: string, word: string) => matches(searchable(text), wordForms(word));
  assert(finds("עונות", "העונה"), "season / seasons");
  assert(!finds("לטעון את הדף", "העונה"), "a short stem only at a word's start");
  assert(finds("תשלום", "תשלומים"), "final letters");
  assert(finds("כספים", "כסף"), "final letters inside a word");
  assert(finds("חיבור", "חיבורי"), "construct form");
  assert(finds("כרטיסיות", "כרטיסייה"), "without vowel letters");
  assert(finds("הנחה", "הנחת"), "construct form");
  assert(finds("owed to you", "owes"));
  assertEquals(questionWords("How do I add a season?"), [["add"], ["season"]]);
});

Deno.test("only pages in this admin's menu, or opened from one", () => {
  const pages = pagesFor("dance-studio", danceMenu).map((p) => p.path);
  assert(pages.includes("/admin/classes/seasons"));
  assert(pages.includes("/admin/people/families"), "opened from Students");
  assert(!pages.includes("/admin/shop/studio"), "not in the menu");
  assert(!pages.includes("/admin/settings?tab=payment"), "a tab not in the menu");
  // Home is no page's parent: a page under /admin with no menu line is left out, not called Home.
  assert(!pagesFor("dance-studio", [{ path: "/admin", label: "Home" }]).some((p) => p.path !== "/admin" && p.label.startsWith("Home")));
  // An older app sends no menu: every page, except one whose wording is all behind a closed
  // switch (Settings › Your plan before the plan switch is on).
  const shown = Object.values(APP_PAGES).filter((page) => page.parts.some((p) => !p.gate)).length;
  assertEquals(pagesFor("dance-studio", undefined).length, shown);
  // Clients' pages for the areas in the menu: enrolling (Classes), not booking or the shop.
  const all = pagesFor("dance-studio", danceMenu);
  assert(all.some((p) => p.path === "/enrol" && p.kind === "client" && p.label.includes("/enrol")));
  assert(all.some((p) => p.path === "/teach" && p.kind === "teacher"));
  assert(!pages.includes("/book"), "no bookings in this menu");
  assert(!pages.includes("/shop"), "no studio shop in this menu");
  // Every kind of business gets the pages, in the base wording when it has none of its own.
  assert(pagesFor("generic", danceMenu).some((p) => p.path === "/admin/classes/seasons"));
});

Deno.test("a question finds the page by its name and wording", () => {
  const seasons = findPages("How do I set the start date of a season?", "en", "dance-studio", danceMenu);
  assertEquals(seasons[0]?.path, "/admin/classes/seasons");
  assert(seasons.length <= 4);
  assert(seasons[0].parts.some((p) => p.words.includes("Start date")));
  assertEquals(seasons[0].kind, "admin");
  assertEquals(seasons[0].label, "Classes › Seasons");

  const security = findPages("where do I turn on two-step sign-in", "en", "dance-studio", danceMenu);
  assertEquals(security[0]?.path, "/admin/settings?tab=security");
});

Deno.test("Hebrew questions search the Hebrew wording", () => {
  const heMenu = [
    { path: "/admin/people", label: "תלמידים" },
    { path: "/admin/classes", label: "שיעורים" },
    { path: "/admin/classes/seasons", label: "שיעורים › עונות" },
    { path: "/admin/classes/teachers", label: "שיעורים › מורים" },
    { path: "/admin/finance/payments", label: "כספים › תשלומים" },
  ];
  const he = findPages("איפה משנים את תאריך הסיום של העונה?", "he", "dance-studio", heMenu);
  assertEquals(he[0]?.path, "/admin/classes/seasons");
});

Deno.test("nothing found for an empty or off-topic question, and each page stays small", () => {
  assertEquals(findPages("how", "en", "dance-studio", danceMenu), []);
  assertEquals(findPages("zzqqxx", "en", "dance-studio", danceMenu), []);
  // The best page may send up to 3,000 characters, every other page up to 1,500 (31 Dec 2026).
  findPages("students payments classes settings", "en", "dance-studio", danceMenu).forEach((page, rank) => {
    assert(page.parts.flatMap((p) => p.words).join(" | ").length <= (rank === 0 ? 3100 : 1600), page.path);
  });
});

Deno.test("a question about what clients do finds the clients' page", () => {
  const enrol = findPages("how do parents enrol their child and sign the health declaration?", "en", "dance-studio", danceMenu);
  assert(enrol.some((p) => p.kind === "client" && p.path.startsWith("/enrol")), enrol.map((p) => p.path).join(","));
});

Deno.test("a dialog inside a page is found, under its part name", () => {
  const found = findPages("how do I record a cash payment?", "en", "dance-studio", danceMenu);
  assert(found.length > 0);
  const text = pagesText(found);
  assert(/for="admin"/.test(text));
  assert(found.some((p) => p.parts.some((part) => /payment/i.test(part.part))), text);
});

Deno.test("the menu from the app is bounded", () => {
  assert(menuSchema.safeParse(danceMenu).success);
  assert(!menuSchema.safeParse(Array.from({ length: 81 }, () => ({ path: "/admin", label: "x" }))).success);
  assert(!menuSchema.safeParse([{ path: "/admin", label: "x".repeat(81) }]).success);
});

// Bug (13 Dec 2026): "how do i edit the wording of the email", asked on Leads, went
// unanswered: Leads has its own email words box, but the page the person was on was only
// nudged, so other pages crowded it out.
Deno.test("bug 13 Dec: the page the person is on is always one of the pages searched", () => {
  const menu = [...danceMenu, { path: "/admin/leads", label: "Leads" }, { path: "/admin/people/notifications", label: "Students › Notifications" }];
  const asked = "how do i edit the wording of the email";
  const onLeads = findPages(asked, "en", "dance-studio", menu, "/admin/leads");
  assert(onLeads.some((p) => p.path === "/admin/leads"), onLeads.map((p) => p.path).join(","));
  assert(onLeads.length <= 4);
  // A follow-up with no words worth looking for still gets the page they're on.
  assertEquals(findPages("what is this page?", "en", "dance-studio", menu, "/admin/leads").map((p) => p.path), ["/admin/leads"]);
  assertEquals(findPages("what is this page?", "en", "dance-studio", menu), []);
  // A person's page counts as the list it was opened from.
  const onPerson = findPages(asked, "en", "dance-studio", menu, "/admin/people/0b7c5d1e");
  assert(onPerson.some((p) => p.path === "/admin/people"));
  // Settings' tabs share one address: the tab that fits the question.
  const onSettings = findPages("where do I turn on two-step sign-in", "en", "dance-studio", menu, "/admin/settings");
  assertEquals(onSettings[0]?.path, "/admin/settings?tab=security");
  // An unknown address below Home doesn't bring in Home.
  assert(!findPages(asked, "en", "dance-studio", menu, "/admin/nowhere").some((p) => p.path === "/admin"));
});

// Bug (25 Dec 2026): hidden features (card set-up, the OpalSwift plan) stayed in the map, so
// Ask OpalSwift could describe them before they were switched on.
Deno.test("hidden features stay out until their switch is on", () => {
  const words = (open: (g: string) => boolean) =>
    pagesFor("dance-studio", undefined, open).flatMap((p) => p.parts.flatMap((part) => part.en)).join(" ");
  assert(!/UPay/.test(words(() => false)));
  assert(/UPay/.test(words((g) => g === "card_onboarding")));
  assert(!/UPay/.test(words((g) => g === "platform_plan")));
  assert(gatesFor(["platform:plan.test"])("platform_plan"));
  // Set-up is sold by email only: its plan-page wording stays out even with the plan open.
  assert(!gatesFor(["platform:plan.test"])("setup_for_sale"));
});

// Bug (25 Dec 2026): a new feature reaches studios on monthly updates on the 1st, but Ask
// OpalSwift described it to them straight away. Its wording waits for the studio's release.
Deno.test("a new feature's wording waits until the studio has it", () => {
  const release = RELEASES.find((r) => !r.awaitingProof && r.gated !== false && !r.liveOn.endsWith("-01"))!;
  const gate = `release:${release.id}` as const;
  const dayItGoesLive = release.liveOn;
  assert(!gatesFor([], { switchOn: false, today: dayItGoesLive })(gate));
  assert(gatesFor([], { switchOn: true, today: dayItGoesLive })(gate));
  assert(gatesFor([], { switchOn: false, subdomain: "hq", today: dayItGoesLive })(gate));
  assert(gatesFor([], { switchOn: false, today: "2999-01-01" })(gate));
  // An id the release list doesn't know is never held back.
  assert(gatesFor([])("release:not_a_release"));
});

Deno.test("pages say what the studio calls its work, and never leave its place open", () => {
  const menu = [{ path: "/admin/projects", label: "Jobs" }];
  const words = studioWordsOf({ skin: "generic", labels: { words: { project: { word: "jobs" } } } });
  const shown = (skin: string, w?: typeof words) => JSON.stringify(pagesFor(skin, menu, undefined, w));
  assert(shown("generic", words).includes("New job"));
  assert(shown("generic").includes("New project"));
  assert(shown("photographer").includes("New shoot"));
  assert(!/%[a-z_]*(project|appointment)/i.test(shown("generic", words)));
});

// Bug (31 Dec 2026): "What other payment integrations can I connect to?" found the payments page,
// but only its first parts were sent, so the AI never saw the provider choice naming YPay and
// Takbull ("Coming soon"). The parts that match the question now go first, each one a short look.
Deno.test("bug 31 Dec: the part of the page the question is about is sent, in English and Hebrew", () => {
  const asks = [
    { language: "en" as const, question: "What other payment integrations can I connect to via OpalSwift?", label: "Settings › Online payments", soon: "Coming soon" },
    { language: "he" as const, question: "לאילו עוד חברות תשלום אפשר להתחבר דרך OpalSwift?", label: "הגדרות › תשלום אונליין", soon: "בקרוב" },
  ];
  for (const { language, question, label, soon } of asks) {
    const menu = language === "en"
      ? [...danceMenu, { path: "/admin/settings?tab=payment", label }]
      : [
        { path: "/admin", label: "בית" },
        { path: "/admin/people", label: "תלמידים" },
        { path: "/admin/finance/payments", label: "כספים › תשלומים" },
        { path: "/admin/settings", label: "הגדרות › עיצוב ולוגו" },
        { path: "/admin/settings?tab=security", label: "הגדרות › התחברות ואבטחה" },
        { path: "/admin/settings?tab=payment", label },
      ];
    const found = findPages(question, language, "dance-studio", menu);
    const payments = found.find((p) => p.path === "/admin/settings?tab=payment");
    assert(payments, `${language}: payments page not found`);
    const sent = JSON.stringify(payments.parts);
    for (const word of ["YPay", "Takbull", soon]) assert(sent.includes(word), `${language}: ${word} not sent`);
  }
});

// 31 Dec 2026: Hebrew questions found the right page far less often than English ones (7 of 12
// against 10 of 12). Real questions, short and vague ones too, in both languages.
const MENU_BOTH: [string, string, string][] = [
  ["/admin", "Home", "בית"], ["/admin/people", "Students", "תלמידים"], ["/admin/people/families", "Students › Families", "תלמידים › משפחות"],
  ["/admin/leads", "Leads", "לידים"], ["/admin/classes", "Classes", "שיעורים"], ["/admin/classes/seasons", "Classes › Seasons", "שיעורים › עונות"],
  ["/admin/classes/levels", "Classes › Class levels", "שיעורים › רמות שיעורים"], ["/admin/classes/teachers", "Classes › Teachers", "שיעורים › מורים"],
  ["/admin/classes/cards", "Classes › Class cards", "שיעורים › כרטיסיות"], ["/admin/finance", "Finance", "כספים"],
  ["/admin/finance/owed", "Finance › Owed to you", "כספים › חייבים לך"], ["/admin/finance/payments", "Finance › Payments", "כספים › תשלומים"],
  ["/admin/finance/receipts", "Finance › Receipts", "כספים › קבלות"], ["/admin/finance/discounts", "Finance › Discounts", "כספים › הנחות"],
  ["/admin/finance/expenses", "Finance › Expenses", "כספים › הוצאות"],
  ["/admin/settings?tab=branding", "Settings › Look & logo", "הגדרות › עיצוב ולוגו"], ["/admin/settings?tab=profile", "Settings › Name & contact", "הגדרות › שם ופרטי קשר"],
  ["/admin/settings?tab=business", "Settings › How you work", "הגדרות › איך עובדים איתך"], ["/admin/settings?tab=features", "Settings › Extra features", "הגדרות › תכונות נוספות"],
  ["/admin/settings?tab=locale", "Settings › Language", "הגדרות › שפה"], ["/admin/settings?tab=payment", "Settings › Online payments", "הגדרות › תשלום אונליין"],
  ["/admin/settings?tab=invoicing", "Settings › Receipts & invoices", "הגדרות › קבלות וחשבוניות"], ["/admin/settings?tab=legal", "Settings › Legal documents", "הגדרות › מסמכים משפטיים"],
  ["/admin/settings?tab=security", "Settings › Sign-in & security", "הגדרות › התחברות ואבטחה"], ["/admin/settings?tab=plan", "Settings › Your plan", "הגדרות › המנוי שלך"],
  ["/admin/settings/waivers", "Settings › Forms to sign", "הגדרות › טפסים לחתימה"],
];
const PAY = ["/admin/settings?tab=payment", "/admin/settings/payments"];
export const BOTH_LANGUAGE_QUESTIONS: [string, string, string[]][] = [
  ["How do I take card payments online?", "איך מקבלים תשלום בכרטיס אשראי?", PAY],
  ["What other payment integrations can I connect to via OpalSwift?", "אילו חיבורי תשלום אחרים אפשר לחבר דרך OpalSwift?", PAY],
  ["How do I add a new student?", "איך מוסיפים תלמידה חדשה?", ["/admin/people"]],
  ["Where do I change my logo?", "איפה משנים את הלוגו?", ["/admin/settings?tab=branding"]],
  ["Who owes me money?", "מי חייב לי כסף?", ["/admin/finance/owed"]],
  ["How do I open a new season?", "איך פותחים עונה חדשה?", ["/admin/classes/seasons"]],
  ["Can parents sign the forms online?", "הורים יכולים לחתום על הטפסים באונליין?", ["/admin/settings/waivers"]],
  ["sibling discount", "הנחת אחים", ["/admin/finance/discounts"]],
  ["change the language", "לשנות שפה", ["/admin/settings?tab=locale"]],
  ["receipts", "קבלות", ["/admin/finance/receipts", "/admin/finance/receipt-settings", "/admin/settings?tab=invoicing"]],
  ["class cards", "כרטיסייה", ["/admin/classes/cards"]],
  ["Where do I see expenses?", "איפה רואים הוצאות?", ["/admin/finance/expenses"]],
  ["Bit", "ביט", PAY],
  ["Can I export everything for my accountant?", "איך מוציאים את הכל לרואה החשבון?", ["/admin/finance", "/admin/finance/receipts", "/admin/finance/payments"]],
  ["teachers", "מורות", ["/admin/classes/teachers"]],
];

Deno.test("bug 31 Dec: Hebrew questions find the right page about as often as English ones", () => {
  const right = { en: 0, he: 0 };
  for (const [en, he, want] of BOTH_LANGUAGE_QUESTIONS) {
    for (const [lang, q] of [["en", en], ["he", he]] as const) {
      const menu = MENU_BOTH.map(([path, enLabel, heLabel]) => ({ path, label: lang === "en" ? enLabel : heLabel }));
      if (want.includes(findPages(q, lang, "dance-studio", menu)[0]?.path ?? "")) right[lang]++;
    }
  }
  // 31 Dec: English 15 of 15, Hebrew 12 of 15 (misses: "ביט", "מוציאים … לרואה החשבון", "מורות").
  assert(right.en >= 14, `English ${right.en} of ${BOTH_LANGUAGE_QUESTIONS.length}`);
  assert(right.he >= 12, `Hebrew ${right.he} of ${BOTH_LANGUAGE_QUESTIONS.length}`);
});
