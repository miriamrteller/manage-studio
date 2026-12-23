/** Studio shop emails. Pure text, so tests and any function can use it. Wording: studio_shop in packages/shared/src/i18n/copy-*.json. */
import type { Language } from "../email-dist/i18n/languages.js";
import { copyIn } from "../email-dist/i18n/copy.js";

export interface ShopEmailLine {
  name: string;
  size: string;
  quantity: number;
}

function lineText(l: ShopEmailLine, lang: Language): string {
  const size = l.size === "One size" ? "" : copyIn(lang)("studio_shop.size", { size: l.size });
  return `• ${l.name}${size}${l.quantity > 1 ? ` ×${l.quantity}` : ""}`;
}

function items(lines: ShopEmailLine[], lang: Language): string {
  return copyIn(lang)("studio_shop.items", { list: lines.map((l) => lineText(l, lang)).join("\n") });
}

/** To the studio when a family has paid: what to get ready, for whom. */
export function buildStudioShopOrderPaidEmail(i: {
  language: Language;
  forName: string;
  totalFormatted: string;
  lines: ShopEmailLine[];
  shopUrl: string;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  return {
    subject: t("studio_shop.paid.subject", { name: i.forName }),
    body:
      t("studio_shop.paid.opening", { name: i.forName, total: i.totalFormatted }) + "\n\n" +
      items(i.lines, i.language) + "\n\n" +
      t("studio_shop.paid.then", { url: i.shopUrl }),
  };
}

/** To the family when the studio has the order ready. */
export function buildFamilyShopOrderReadyEmail(i: {
  language: Language;
  studioName: string;
  forName: string;
  lines: ShopEmailLine[];
  portalUrl: string;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  return {
    subject: t("studio_shop.ready.subject"),
    body:
      t("studio_shop.ready.opening", { name: i.forName, studio: i.studioName }) + "\n\n" +
      items(i.lines, i.language) + "\n\n" +
      t("studio_shop.ready.then", { url: i.portalUrl }),
  };
}

/**
 * To the buyer when they order on the public Shop page. Card: the pay link, and that the
 * items are kept for 48 hours. Paying the studio directly: how to pay and collect.
 */
export function buildBuyerShopOrderPlacedEmail(i: {
  language: Language;
  studioName: string;
  buyerName: string;
  totalFormatted: string;
  lines: ShopEmailLine[];
  payByCash: boolean;
  /** Card orders only. */
  payUrl: string | null;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  return {
    subject: t("studio_shop.placed.subject", { studio: i.studioName }),
    body:
      t("studio_shop.placed.opening", { name: i.buyerName, total: i.totalFormatted }) + "\n\n" +
      items(i.lines, i.language) + "\n\n" +
      (i.payByCash ? t("studio_shop.placed.pay_studio") : t("studio_shop.placed.pay_card", { url: String(i.payUrl) })),
  };
}

/** To the studio when a public Shop page buyer will pay the studio directly. */
export function buildStudioShopOrderSentInEmail(i: {
  language: Language;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string | null;
  totalFormatted: string;
  lines: ShopEmailLine[];
  shopUrl: string;
}): { subject: string; body: string } {
  const t = copyIn(i.language);
  const contact = [i.buyerEmail, i.buyerPhone].filter(Boolean).join(", ");
  return {
    subject: t("studio_shop.sent_in.subject", { name: i.buyerName }),
    body:
      t("studio_shop.sent_in.opening", { name: i.buyerName, contact, total: i.totalFormatted }) + "\n\n" +
      items(i.lines, i.language) + "\n\n" +
      t("studio_shop.sent_in.then", { url: i.shopUrl }),
  };
}
