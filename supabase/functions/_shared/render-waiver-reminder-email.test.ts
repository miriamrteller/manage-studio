import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { renderWaiverReminderHtml } from "./render-waiver-reminder-email.ts";

const base = {
  schoolName: "Studio <A>",
  recipientName: "Parent",
  className: "Kita 3-5",
  signUrl: "https://app.example.test/enrol/complete?engagementId=e1&wt=abc",
  deadlineDate: "2027-02-01T10:00:00.000Z",
  isUrgent: false,
  primaryColor: "#7c3aed",
  accentColor: "#db2777",
};

Deno.test("waiver reminder renders without React and fills every placeholder", () => {
  for (const language of ["en", "he"] as const) {
    for (const vertical of [null, "dance-studio", "photographer"]) {
      for (const isUrgent of [false, true]) {
        const { html, subject } = renderWaiverReminderHtml({ ...base, language, vertical, isUrgent });
        assert(!html.includes("{{"), `placeholder left in ${language}/${vertical}/${isUrgent}`);
        assert(!html.includes("var(--email-"), "css variable left");
        assertStringIncludes(html, "Kita 3-5");
        assertStringIncludes(html, "Parent");
        assertStringIncludes(html, "engagementId=e1&amp;wt=abc");
        assertStringIncludes(html, "Studio &lt;A&gt;");
        assertStringIncludes(subject, "Kita 3-5");
        assert(!subject.includes("{"), `subject not filled: ${subject}`);
      }
    }
  }
});

Deno.test("dance studios get the health declaration wording", () => {
  const { html, subject } = renderWaiverReminderHtml({ ...base, language: "en", vertical: "dance-studio" });
  assertEquals(subject, "Reminder: sign your health declaration for Kita 3-5");
  assertStringIncludes(html, "Sign Your Health Declaration Now");
  assertStringIncludes(html, "Monday, 1 February 2027");
});

Deno.test("urgent reminder uses the urgent subject", () => {
  const { subject } = renderWaiverReminderHtml({ ...base, language: "en", vertical: null, isUrgent: true });
  assertStringIncludes(subject, "URGENT");
});

Deno.test("the studio's own Forms to sign setting names the form, not its skin (audit N7)", () => {
  const on = renderWaiverReminderHtml({ ...base, language: "en", vertical: "generic", healthDeclarations: true });
  assertEquals(on.subject, "Reminder: sign your health declaration for Kita 3-5");
  const off = renderWaiverReminderHtml({ ...base, language: "en", vertical: "dance-studio", healthDeclarations: false });
  assert(!off.subject.includes("health declaration"));
});
