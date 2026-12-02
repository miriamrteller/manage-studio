import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { APP_MAP } from "./app-map.ts";
import { findPages, menuSchema, pagesFor, questionWords, wordForms } from "./app-pages.ts";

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

Deno.test("the app map has the admin pages of both guided kinds of business, in both languages", () => {
  for (const skin of ["photographer", "dance-studio"]) {
    const map = APP_MAP[skin];
    assert(map["/admin/people"], skin);
    assert(map["/admin/settings?tab=legal"], skin);
    for (const [path, words] of Object.entries(map)) {
      assert(path.startsWith("/admin"), path);
      assert(words.en.length > 0 && words.he.length > 0, path);
    }
  }
  assert(APP_MAP["dance-studio"]["/admin/classes/seasons"].en.includes("Season Name"));
  assertEquals(APP_MAP.generic, undefined);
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
  // An older app sends no menu: every page of the kind of business.
  assertEquals(pagesFor("dance-studio", undefined).length, Object.keys(APP_MAP["dance-studio"]).length);
  assertEquals(pagesFor("generic", danceMenu), []);
});

Deno.test("a question finds the page by its name and wording", () => {
  const seasons = findPages("How do I set the start date of a season?", "en", "dance-studio", danceMenu);
  assertEquals(seasons[0]?.path, "/admin/classes/seasons");
  assert(seasons.length <= 4);
  assert(seasons[0].words.includes("Start Date"));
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
    assert(page.words.join(" | ").length <= 1600, page.path);
  }
});

Deno.test("the menu from the app is bounded", () => {
  assert(menuSchema.safeParse(danceMenu).success);
  assert(!menuSchema.safeParse(Array.from({ length: 81 }, () => ({ path: "/admin", label: "x" }))).success);
  assert(!menuSchema.safeParse([{ path: "/admin", label: "x".repeat(81) }]).success);
});
