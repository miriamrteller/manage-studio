import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { APP_PAGES, SKIN_WORDING } from "./app-map.ts";
import { findPages, menuSchema, pagesFor, pagesText, questionWords, wordForms } from "./app-pages.ts";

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
  assert(seasons.includes("Season Name"));
  // A dialog used on many pages is now in the map, marked shared.
  assert(Object.values(APP_PAGES).some((page) => page.parts.some((p) => p.shared)));
  assert(SKIN_WORDING.photographer && SKIN_WORDING["dance-studio"]);
  assertEquals(SKIN_WORDING.generic, undefined);
});

Deno.test("word forms: plurals and Hebrew prefixes", () => {
  assert(wordForms("classes").includes("class"));
  assert(wordForms("והשיעורים").includes("שיעורים"));
  assert(wordForms("העונה").includes("עונ"), "matches עונות");
  assert(wordForms("תשלומים").includes("תשלום"));
  assertEquals(questionWords("How do I add a season?"), [["add"], ["season"]]);
});

Deno.test("only pages in this admin's menu, or opened from one", () => {
  const pages = pagesFor("dance-studio", danceMenu).map((p) => p.path);
  assert(pages.includes("/admin/classes/seasons"));
  assert(pages.includes("/admin/people/import"), "opened from Students");
  assert(!pages.includes("/admin/shop/studio"), "not in the menu");
  assert(!pages.includes("/admin/settings?tab=payment"), "a tab not in the menu");
  // Home is no page's parent: a page under /admin with no menu line is left out, not called Home.
  assert(!pagesFor("dance-studio", [{ path: "/admin", label: "Home" }]).some((p) => p.path !== "/admin" && p.label.startsWith("Home")));
  // An older app sends no menu: every page.
  assertEquals(pagesFor("dance-studio", undefined).length, Object.keys(APP_PAGES).length);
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
  assert(seasons[0].parts.some((p) => p.words.includes("Start Date")));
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
  for (const page of findPages("students payments classes settings", "en", "dance-studio", danceMenu)) {
    assert(page.parts.flatMap((p) => p.words).join(" | ").length <= 1600, page.path);
  }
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
