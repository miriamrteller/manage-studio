import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  ageReviewAgeDisplay,
  renderAgeReviewRequestedNotice,
  renderClassCancellationNotice,
  renderOtpNotice,
  renderWaiverCancelledNotice,
  type RenderedNotice,
} from "./render-notice-emails.ts";

const colours = { primaryColor: "#7c3aed", accentColor: "#db2777" };
const schoolName = "Studio <A>";
const LANGUAGES = ["en", "he"] as const;

function assertFilled({ html, subject }: RenderedNotice, label: string) {
  assert(!html.includes("{{"), `placeholder left in ${label}`);
  assert(!html.includes("var(--email-"), `css variable left in ${label}`);
  assert(!/\{[a-zA-Z]+\}/.test(subject), `subject not filled in ${label}: ${subject}`);
  assertStringIncludes(html, "Studio &lt;A&gt;");
  assertStringIncludes(html, colours.primaryColor);
  assert(html.includes(language(label) === "he" ? 'dir="rtl"' : 'dir="ltr"'), `direction in ${label}`);
}

function language(label: string): string {
  return label.split("/")[0];
}

Deno.test("code email renders without React, code spaced and plain", () => {
  for (const lang of LANGUAGES) {
    for (const usageContext of ["email_verification", "whatsapp_verification", "security_reset"] as const) {
      for (const recipientName of ["Dana", undefined]) {
        const label = `${lang}/${usageContext}/${recipientName ?? "-"}`;
        const out = renderOtpNotice({ ...colours, language: lang, schoolName, code: "482 913", expiresInMinutes: 7, recipientName, usageContext });
        assertFilled(out, label);
        assertStringIncludes(out.html, "4 8 2 9 1 3");
        assertStringIncludes(out.html, "482913");
        assertStringIncludes(out.html, "7");
        if (recipientName) assertStringIncludes(out.html, "Dana");
        assertStringIncludes(out.subject, schoolName);
      }
    }
  }
});

Deno.test("class cancelled renders without React and promises no credit or refund", () => {
  for (const lang of LANGUAGES) {
    for (const cancellationReason of ["Payment was not completed within 7 days", undefined]) {
      const label = `${lang}/${cancellationReason ? "reason" : "-"}`;
      const out = renderClassCancellationNotice({
        ...colours, language: lang, schoolName, recipientName: "Dana", className: "Ballet 4-6", cancellationReason,
      });
      assertFilled(out, label);
      assertStringIncludes(out.html, "Dana");
      assertStringIncludes(out.html, "Ballet 4-6");
      assertStringIncludes(out.subject, "Ballet 4-6");
      assertEquals(out.html.includes("Payment was not completed"), Boolean(cancellationReason), label);
      for (const promise of [/credit/i, /refund/i, /makeup/i, /make-up/i, /זיכוי/, /החזר/]) {
        assert(!promise.test(out.html), `${label} promises ${promise}`);
      }
      if (lang === "he") assert(!/Best regards|Team|Reason:/.test(out.html), "English line in the Hebrew email");
    }
  }
});

Deno.test("form cancelled renders without React for every kind of form", () => {
  for (const lang of LANGUAGES) {
    for (const vertical of [null, "dance-studio", "photographer"]) {
      const label = `${lang}/${vertical}`;
      const out = renderWaiverCancelledNotice({
        ...colours, language: lang, schoolName, vertical, recipientName: "Dana", className: "Ballet 4-6",
        refundNote: "No payment was taken.",
      });
      assertFilled(out, label);
      assertStringIncludes(out.html, "Dana");
      assertStringIncludes(out.html, "No payment was taken.");
      assertStringIncludes(out.subject, "Ballet 4-6");
    }
  }
});

Deno.test("age check notice renders without React and fills the subject", () => {
  for (const lang of LANGUAGES) {
    const out = renderAgeReviewRequestedNotice({
      ...colours, language: lang, schoolName, studentName: "Noa", className: "Ballet 4-6",
      studentAge: 7, classAgeRange: "4-6", parentNote: "She has danced for two years <3",
      reviewUrl: "https://app.example.test/admin/students?engagement=e1",
    });
    assertFilled(out, `${lang}/default`);
    assertStringIncludes(out.html, "7 / 4-6");
    assertStringIncludes(out.html, "two years &lt;3");
    assertStringIncludes(out.html, "engagement=e1");
    assertStringIncludes(out.subject, "Noa");
  }
});

Deno.test("age cell matches the React template", () => {
  assertEquals(ageReviewAgeDisplay(7, "4-6"), "7 / 4-6");
  assertEquals(ageReviewAgeDisplay(7, undefined), "7");
  assertEquals(ageReviewAgeDisplay(undefined, "4-6"), "4-6");
  assertEquals(ageReviewAgeDisplay(undefined, undefined), "—");
});
