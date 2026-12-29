/** Photo shop emails. Pure text only, so tests and any function can use it. Wording: photo_shop in packages/shared/src/i18n/copy-*.json. */
import type { StudioWords } from "../email-dist/config/studio-words.js";
import type { Language } from "../email-dist/i18n/languages.js";
import { copyIn } from "../email-dist/i18n/copy.js";
import { proofReminderEnding } from "../pay-direct/email-copy.ts";

export interface StudioOrderEmailInput {
  language: Language;
  clientName: string;
  totalFormatted: string;
  photos: { fileName: string; key: string }[];
  shootUrl: string;
  /** Sent in to be paid in cash: not paid yet. */
  payInCash?: boolean;
  /** With payInCash: the ways the studio offers, e.g. "by Bit or in cash" (default "in cash"). */
  payHow?: string | null;
}

export function buildStudioOrderEmail(i: StudioOrderEmailInput): { subject: string; body: string } {
  const t = copyIn(i.language);
  const list = i.photos.map((p) => `• ${p.fileName} (${p.key})`).join("\n");
  const vars = { client: i.clientName, count: i.photos.length, total: i.totalFormatted, list, url: i.shootUrl };
  if (i.payInCash) {
    const how = i.payHow || t("photo_shop.studio_order.in_cash");
    return {
      subject: t("photo_shop.studio_order.cash_subject", { ...vars, how }),
      body: t("photo_shop.studio_order.cash_body", { ...vars, how }),
    };
  }
  return { subject: t("photo_shop.studio_order.subject", vars), body: t("photo_shop.studio_order.body", vars) };
}

export interface ClientPayDirectEmailInput {
  language: Language;
  studioName: string;
  photoCount: number;
  totalFormatted: string;
  /** The studio's ways to pay with their details, already written out (one paragraph each). */
  ways: string;
  /** A payment screenshot is asked for (Bit / bank transfer on offer). */
  asksForProof: boolean;
  /** The order's payment page: pick a way, pay, send the screenshot. */
  payUrl: string;
  /** The reminder only: the studio's own words (emailTexts payment_proof_reminder). */
  words?: { message: string; signoff: string } | null;
}

/** To the client, an order to pay the studio by Bit or bank transfer: how to pay. */
export function buildClientPayDirectEmail(i: ClientPayDirectEmailInput): { subject: string; body: string } {
  const t = copyIn(i.language);
  const photos = t("photo_shop.photos", { count: i.photoCount });
  return {
    subject: t("photo_shop.pay_direct.subject", { studio: i.studioName }),
    body:
      t("photo_shop.pay_direct.thanks", { photos, total: i.totalFormatted }) + "\n\n" +
      t("photo_shop.pay_direct.ways", { ways: i.ways }) + "\n\n" +
      t(i.asksForProof ? "photo_shop.pay_direct.choose_and_send" : "photo_shop.pay_direct.choose", { url: i.payUrl }) + "\n\n" +
      t("photo_shop.pay_direct.then"),
  };
}

/** Reminder to the client: please send the payment screenshot. */
export function buildClientProofReminderEmail(i: ClientPayDirectEmailInput): { subject: string; body: string } {
  const t = copyIn(i.language);
  const photos = t("photo_shop.photos", { count: i.photoCount });
  return {
    subject: t("photo_shop.proof_reminder.subject", { studio: i.studioName }),
    body:
      (i.words?.message?.trim()
        ? i.words.message.trim() + "\n\n" + t("pay_direct.reminder.for", { about: `${photos}, ${i.totalFormatted}` })
        : t("photo_shop.proof_reminder.thanks", { photos, total: i.totalFormatted })) + "\n\n" +
      (i.ways ? t("pay_direct.ways_if_unpaid", { ways: i.ways }) + "\n\n" : "") +
      t("pay_direct.send_screenshot", { url: i.payUrl }) + "\n\n" +
      proofReminderEnding(i.language) +
      (i.words?.signoff?.trim() ? "\n\n" + i.words.signoff.trim() : ""),
  };
}

/** To the studio: the client sent a payment screenshot. */
export function buildStudioProofEmail(i: {
  language: Language;
  clientName: string;
  photoCount: number;
  totalFormatted: string;
  /** e.g. "by Bit" / "בביט"; empty when not known. */
  payHow: string;
  shootUrl: string;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  const vars = { client: i.clientName, how: i.payHow ? ` ${i.payHow}` : "", count: i.photoCount, total: i.totalFormatted, url: i.shootUrl };
  return { subject: t("photo_shop.studio_proof.subject", vars), body: t("photo_shop.studio_proof.body", vars) };
}

export function buildClientDeliveredEmail(
  i: {
    language: Language;
    studioName: string;
    photoCount: number;
    downloadUrl: string;
    portalUrl: string;
    /** The studio's own opening and sign-off (owner, 17 Dec 2026); the links stay. */
    words?: OwnWords;
  },
): { subject: string; body: string } {
  const t = copyIn(i.language);
  const opening = ownMessage(i.words) || t("photo_shop.delivered.sent", { studio: i.studioName, count: i.photoCount });
  return {
    subject: t("photo_shop.delivered.subject"),
    body: withSignoff(
      `${opening}\n\n` + t("photo_shop.delivered.links", { download: i.downloadUrl, portal: i.portalUrl }),
      i.words,
    ),
  };
}

/** The studio's own words for a plain email, in the client's language. */
export interface OwnWords {
  message?: string | null;
  signoff?: string | null;
}

function ownMessage(words: OwnWords | undefined): string {
  return words?.message?.trim() ?? "";
}

function withSignoff(body: string, words: OwnWords | undefined): string {
  const signoff = words?.signoff?.trim();
  return signoff ? `${body}\n\n${signoff}` : body;
}

/** "Email shop link to client": the shoot's photos are ready to view and order. */
export function buildClientShopLinkEmail(
  i: { language: Language; studioName: string; url: string; days: number; words?: OwnWords; studioWords?: StudioWords },
): { subject: string; body: string } {
  const t = copyIn(i.language, i.studioWords);
  const opening = ownMessage(i.words) || t("photo_shop.shop_link.ready", { studio: i.studioName });
  return {
    subject: t("photo_shop.shop_link.subject"),
    body: withSignoff(`${opening}\n${i.url}\n\n` + t("photo_shop.shop_link.days", { days: i.days }), i.words),
  };
}
