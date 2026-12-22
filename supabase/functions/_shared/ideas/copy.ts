/**
 * Studio ideas: every email (owner, 21 Dec 2026: "super concise, as close to a one-liner as
 * possible without losing clarity"). Studio emails go from OpalSwift in the studio admin's
 * language; the owner's email is in English like her other Feedback emails.
 * Pure: builds subject and HTML, the caller sends.
 */
import { isolate } from "../bidi.ts";
import type { Language } from "../email-dist/i18n/languages.js";
import type { IdeaPlan } from "./plan.ts";

export interface IdeaEmail {
  subject: string;
  html: string;
}

interface Button {
  label: string;
  url: string;
  primary?: boolean;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** Plain, phone-friendly HTML: paragraphs, an optional list, buttons. Text is escaped here. */
export function ideaEmailHtml(dir: "ltr" | "rtl", parts: { lines: string[]; list?: string[]; after?: string[]; buttons?: Button[] }): string {
  const p = (l: string) => `<p style="margin:0 0 12px">${esc(l)}</p>`;
  const list = parts.list?.length
    ? `<ul style="margin:0 0 12px;padding-${dir === "rtl" ? "right" : "left"}:20px">${parts.list.map((l) => `<li style="margin:0 0 4px">${esc(l)}</li>`).join("")}</ul>`
    : "";
  const buttons = (parts.buttons ?? [])
    .map((b) => {
      const style = b.primary === false
        ? "border:1px solid #9ca3af;color:#111827;background:#ffffff"
        : "background:#111827;color:#ffffff;border:1px solid #111827";
      return `<a href="${esc(b.url)}" style="display:inline-block;margin:0 0 8px;margin-${dir === "rtl" ? "left" : "right"}:8px;padding:10px 16px;${style};text-decoration:none;border-radius:6px;font-weight:bold">${esc(b.label)}</a>`;
    })
    .join("");
  return `<!doctype html><html dir="${dir}"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:560px">`
    + parts.lines.map(p).join("") + list
    + (buttons ? `<p style="margin:16px 0">${buttons}</p>` : "")
    + (parts.after ?? []).map((l) => `<p style="margin:0 0 12px;font-size:13px;color:#4b5563">${esc(l)}</p>`).join("")
    + `</body></html>`;
}


function planList(language: Language, plan: Pick<IdeaPlan, "what" | "where" | "todo">): string[] {
  return language === "he"
    ? [`מה זה עושה: ${plan.what}`, `איפה: ${plan.where}`, `מה צריך לעשות: ${plan.todo}`]
    : [`What it does: ${plan.what}`, `Where: ${plan.where}`, `What you do: ${plan.todo}`];
}

/** At once, when the idea arrives: we got it, a plan follows within a day. */
export function receivedEmail(i: { language: Language; pageUrl: string }): IdeaEmail {
  return i.language === "he"
    ? {
      subject: "קיבלנו את הרעיון שלך",
      html: ideaEmailHtml("rtl", {
        lines: ["תודה, קיבלנו את הרעיון שלך. נבדוק אותו לעומק ונשלח לך תוכנית במייל תוך יום."],
        buttons: [{ label: "לרעיון שלך", url: i.pageUrl, primary: false }],
      }),
    }
    : {
      subject: "We got your idea",
      html: ideaEmailHtml("ltr", {
        lines: ["Thanks, we got your idea. We'll check it carefully and email you a plan within a day."],
        buttons: [{ label: "See your idea", url: i.pageUrl, primary: false }],
      }),
    };
}

/** The plan for the studio to confirm. `round` is 0 for the first plan, 1 after one set of changes. */
export function planEmail(i: { language: Language; plan: IdeaPlan; round: number; pageUrl: string }): IdeaEmail {
  const yesUrl = `${i.pageUrl}?answer=yes`;
  if (i.language === "he") {
    return {
      subject: i.round > 0 ? "הרעיון שלך: התוכנית המעודכנת" : "הרעיון שלך: זה מה שהתכוונת?",
      html: ideaEmailHtml("rtl", {
        lines: [i.round > 0 ? "עדכנו את התוכנית לפי מה שכתבת:" : "תודה על הרעיון. זו התוכנית:"],
        list: planList("he", i.plan),
        buttons: [{ label: "כן, בדיוק", url: yesUrl }, { label: "להציע שינויים", url: i.pageUrl, primary: false }],
        after: ["אחרי זה OpalSwift מחליטים אם לבנות אותו. נעדכן אותך בכל מקרה."],
      }),
    };
  }
  return {
    subject: i.round > 0 ? "Your idea: the updated plan" : "Your idea: is this what you meant?",
    html: ideaEmailHtml("ltr", {
      lines: [i.round > 0 ? "We've updated the plan with your changes:" : "Thanks for your idea. Here's the plan:"],
      list: planList("en", i.plan),
      buttons: [{ label: "Yes, that's it", url: yesUrl }, { label: "Suggest changes", url: i.pageUrl, primary: false }],
      after: ["Next, OpalSwift decides whether to build it. We'll email you either way."],
    }),
  };
}

/** After the last round of changes: the final plan, now with the owner. */
export function finalPlanEmail(i: { language: Language; plan: IdeaPlan }): IdeaEmail {
  if (i.language === "he") {
    return {
      subject: "הרעיון שלך: התוכנית הסופית",
      html: ideaEmailHtml("rtl", {
        lines: ["זו התוכנית הסופית, עם השינויים שלך:"],
        list: planList("he", i.plan),
        after: ["עכשיו OpalSwift מחליטים אם לבנות אותו. נעדכן אותך בכל מקרה."],
      }),
    };
  }
  return {
    subject: "Your idea: the final plan",
    html: ideaEmailHtml("ltr", {
      lines: ["Here's the final plan, with your changes:"],
      list: planList("en", i.plan),
      after: ["OpalSwift now decides whether to build it. We'll email you either way."],
    }),
  };
}

/** The owner tapped Build it. */
export function buildingEmail(language: Language): IdeaEmail {
  return language === "he"
    ? { subject: "הרעיון שלך: אנחנו בונים אותו", html: ideaEmailHtml("rtl", { lines: ["חדשות טובות: אנחנו בונים את הרעיון שלך. נשלח לך מייל כשהוא מוכן."] }) }
    : { subject: "Your idea: we're building it", html: ideaEmailHtml("ltr", { lines: ["Good news: we're building your idea. We'll email you when it's ready."] }) };
}

/** The owner tapped Not doing. `note` is her line (prefilled with the plan's decline line). */
export function declinedEmail(language: Language, note: string): IdeaEmail {
  const extra = note.trim() ? [note.trim()] : [];
  return language === "he"
    ? { subject: "הרעיון שלך: לא הפעם", html: ideaEmailHtml("rtl", { lines: ["תודה על הרעיון. כרגע לא נבנה אותו.", ...extra] }) }
    : { subject: "Your idea: not this time", html: ideaEmailHtml("ltr", { lines: ["Thanks for your idea. We won't build it for now.", ...extra] }) };
}

/** The feature built from the idea reached the studio. */
export function liveEmail(i: { language: Language; plan: Pick<IdeaPlan, "what"> | null; url: string }): IdeaEmail {
  const what = i.plan?.what ? [i.plan.what] : [];
  return i.language === "he"
    ? {
      subject: "הרעיון שלך נמצא עכשיו ב־OpalSwift",
      html: ideaEmailHtml("rtl", { lines: ["הרעיון שלך נמצא עכשיו ב־OpalSwift. תודה!", ...what], buttons: [{ label: "לצפייה", url: i.url }] }),
    }
    : {
      subject: "Your idea is now in OpalSwift",
      html: ideaEmailHtml("ltr", { lines: ["Your idea is now in OpalSwift. Thank you!", ...what], buttons: [{ label: "Take a look", url: i.url }] }),
    };
}

/** To the owner: the studio's version is final, decide. English, like her other Feedback emails. */
export function ownerDecideEmail(i: {
  studioName: string;
  idea: string;
  plan: IdeaPlan | null;
  changes: readonly string[];
  url: string;
}): IdeaEmail {
  const plan = i.plan;
  const lines = [`${i.studioName} has a final version of their idea.`, `Idea: ${i.idea}`];
  const list = plan
    ? [
      ...planList("en", plan).map((l) => (/[\u0590-\u05ff]/.test(l) ? isolate(l) : l)),
      `Helps: ${(plan.fit_counts ?? []).map((f) => `${f.name} (${f.studios} ${f.studios === 1 ? "studio" : "studios"})`).join(", ") || "only this studio"}`,
      `Sensible addition for similar businesses: ${plan.sensible ? "yes" : "no"}`,
      `Changes something studios rely on: ${plan.breaking ? `YES. ${plan.breaking_note}` : "no"}`,
      ...(plan.already ? [`Already in OpalSwift: ${plan.already}`] : []),
      ...(plan.part_of ? [`Part of: ${plan.part_of}`] : []),
      ...(plan.concerns ? [`Concerns: ${plan.concerns}`] : []),
      `Recommended: ${plan.recommend === "build" ? "Build it" : "Not doing"}. ${plan.reason}`,
    ]
    : ["No plan came in time, so this is the studio's own text."];
  if (i.changes.length) list.push(`Studio's changes: ${i.changes.join(" / ")}`);
  return {
    subject: `Idea to decide: ${i.studioName}`.replace(/[\r\n]+/g, " ").slice(0, 150),
    html: ideaEmailHtml("ltr", {
      lines,
      list,
      buttons: [{ label: "Build it or Not doing", url: i.url }],
      after: plan ? ["The full plan is on Platform > Feedback."] : [],
    }),
  };
}
