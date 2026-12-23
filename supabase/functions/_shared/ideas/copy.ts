/**
 * Studio ideas: every email (owner, 21 Dec 2026: "super concise, as close to a one-liner as
 * possible without losing clarity"). Studio emails go from OpalSwift in the studio admin's
 * language; the owner's email is in English like her other Feedback emails.
 * Pure: builds subject and HTML, the caller sends.
 */
import { isolate } from "../bidi.ts";
import { directionOf, type Language } from "../email-dist/i18n/languages.js";
import { copyIn } from "../email-dist/i18n/copy.js";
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
  const t = copyIn(language);
  return [t("ideas.plan_what", { text: plan.what }), t("ideas.plan_where", { text: plan.where }), t("ideas.plan_todo", { text: plan.todo })];
}

/** At once, when the idea arrives: we got it, a plan follows within a day. */
export function receivedEmail(i: { language: Language; pageUrl: string }): IdeaEmail {
  const t = copyIn(i.language);
  return {
    subject: t("ideas.received_subject"),
    html: ideaEmailHtml(directionOf(i.language), {
      lines: [t("ideas.received_line")],
      buttons: [{ label: t("ideas.received_button"), url: i.pageUrl, primary: false }],
    }),
  };
}

/** The plan for the studio to confirm. `round` is 0 for the first plan, 1 after one set of changes. */
export function planEmail(i: { language: Language; plan: IdeaPlan; round: number; pageUrl: string }): IdeaEmail {
  const t = copyIn(i.language);
  const yesUrl = `${i.pageUrl}?answer=yes`;
  const updated = i.round > 0;
  return {
    subject: t(updated ? "ideas.plan_subject_updated" : "ideas.plan_subject"),
    html: ideaEmailHtml(directionOf(i.language), {
      lines: [t(updated ? "ideas.plan_line_updated" : "ideas.plan_line")],
      list: planList(i.language, i.plan),
      buttons: [{ label: t("ideas.plan_yes"), url: yesUrl }, { label: t("ideas.plan_changes"), url: i.pageUrl, primary: false }],
      after: [t("ideas.plan_after")],
    }),
  };
}

/** After the last round of changes: the final plan, now with the owner. */
export function finalPlanEmail(i: { language: Language; plan: IdeaPlan }): IdeaEmail {
  const t = copyIn(i.language);
  return {
    subject: t("ideas.final_subject"),
    html: ideaEmailHtml(directionOf(i.language), {
      lines: [t("ideas.final_line")],
      list: planList(i.language, i.plan),
      after: [t("ideas.final_after")],
    }),
  };
}

/** The owner tapped Build it. */
export function buildingEmail(language: Language): IdeaEmail {
  const t = copyIn(language);
  return { subject: t("ideas.building_subject"), html: ideaEmailHtml(directionOf(language), { lines: [t("ideas.building_line")] }) };
}

/** The owner tapped Not doing. `note` is her line (prefilled with the plan's decline line). */
export function declinedEmail(language: Language, note: string): IdeaEmail {
  const t = copyIn(language);
  const extra = note.trim() ? [note.trim()] : [];
  return { subject: t("ideas.declined_subject"), html: ideaEmailHtml(directionOf(language), { lines: [t("ideas.declined_line"), ...extra] }) };
}

/** The feature built from the idea reached the studio. */
export function liveEmail(i: { language: Language; plan: Pick<IdeaPlan, "what"> | null; url: string }): IdeaEmail {
  const t = copyIn(i.language);
  const what = i.plan?.what ? [i.plan.what] : [];
  return {
    subject: t("ideas.live_subject"),
    html: ideaEmailHtml(directionOf(i.language), { lines: [t("ideas.live_line"), ...what], buttons: [{ label: t("ideas.live_button"), url: i.url }] }),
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
