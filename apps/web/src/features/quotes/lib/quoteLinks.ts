import { whatsAppNumber } from '@shared/format';

export { whatsAppNumber };

/** Public link for a quote on the tenant's own site (the admin is already on it). */
export function quotePublicUrl(token: string, origin: string = window.location.origin): string {
  return `${origin}/quote/${token}`;
}

/**
 * WhatsApp share link with the quote URL prefilled. The studio's own WhatsApp
 * opens, so no template approval is needed (send-notification's WhatsApp path
 * requires a Twilio template SID and cannot carry the link yet).
 */
export function quoteWhatsAppUrl(phone: string | null, message: string): string {
  const number = phone ? whatsAppNumber(phone) : null;
  const text = encodeURIComponent(message);
  return number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`;
}
