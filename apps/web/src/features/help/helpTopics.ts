import { safeVertical, type VerticalId } from '@shared/index';

/**
 * In-app help guides (Admin → Help, /admin/help).
 *
 * Each guide is one task, written in en.json / he.json under `help.topics.<id>`
 * (title, summary, steps, and notes: what else to know, when there is any). `verticals` says which kinds of business it is for,
 * so a photographer never sees class-studio steps. `path` is the page the
 * guide's "Open this page" button goes to.
 *
 * These guides are the only source Ask OpalSwift answers from (a copy is
 * generated into supabase/functions/_shared/help-guides.ts by
 * scripts/build-help-guides.mjs), so keep them short, factual and in step with the
 * screens: a PR that changes a flow updates its guide in both languages.
 */
export type HelpTopic = {
  id: string;
  verticals: readonly VerticalId[];
  path: string;
};

export const HELP_TOPICS: readonly HelpTopic[] = [
  { id: 'packages', verticals: ['photographer'], path: '/admin/bookings/packages' },
  { id: 'contract', verticals: ['photographer'], path: '/admin/settings/waivers' },
  { id: 'shoot_requests', verticals: ['photographer'], path: '/admin/bookings/diary' },
  { id: 'new_shoot', verticals: ['photographer'], path: '/admin/projects' },
  { id: 'quotes', verticals: ['photographer'], path: '/admin/projects/quotes' },
  { id: 'payments', verticals: ['photographer'], path: '/admin/projects' },
  { id: 'cancel_shoot', verticals: ['photographer'], path: '/admin/projects' },
  { id: 'smugmug', verticals: ['photographer'], path: '/admin/shop/photos' },
  { id: 'check_gallery', verticals: ['photographer'], path: '/admin/projects' },
  { id: 'send_gallery', verticals: ['photographer'], path: '/admin/projects' },
  { id: 'photo_prices', verticals: ['photographer'], path: '/admin/shop/photos' },
  { id: 'photo_orders', verticals: ['photographer'], path: '/admin/shop/photos' },
  { id: 'client_view', verticals: ['photographer'], path: '/admin/shop/photos' },
  { id: 'automatic_emails', verticals: ['photographer'], path: '/admin/projects/quotes' },
  { id: 'client_notifications', verticals: ['photographer'], path: '/admin/people/notifications' },
  // Dance studios (classes, seasons, parents enrolling children).
  { id: 'seasons', verticals: ['dance-studio'], path: '/admin/classes/seasons' },
  { id: 'levels', verticals: ['dance-studio'], path: '/admin/classes/levels' },
  { id: 'new_class', verticals: ['dance-studio'], path: '/admin/classes' },
  { id: 'teachers', verticals: ['dance-studio'], path: '/admin/classes/teachers' },
  { id: 'parents_enrol', verticals: ['dance-studio'], path: '/classes' },
  { id: 'enrol_student', verticals: ['dance-studio'], path: '/admin/people' },
  { id: 'class_payments', verticals: ['dance-studio'], path: '/admin/finance/payments' },
  { id: 'class_discounts', verticals: ['dance-studio'], path: '/admin/finance/discounts' },
  { id: 'class_cards', verticals: ['dance-studio'], path: '/admin/classes/cards' },
  { id: 'signed_forms', verticals: ['dance-studio'], path: '/admin/settings/waivers' },
  { id: 'register', verticals: ['dance-studio'], path: '/admin/classes' },
  { id: 'email_class', verticals: ['dance-studio'], path: '/admin/classes' },
  { id: 'class_emails', verticals: ['dance-studio'], path: '/admin/people/notifications' },
  { id: 'notifications', verticals: ['dance-studio'], path: '/admin/people/notifications' },
  { id: 'email_words', verticals: ['dance-studio'], path: '/admin/people' },
  // Every kind of business.
  { id: 'import', verticals: ['photographer', 'dance-studio', 'beautician', 'generic'], path: '/admin/import' },
  { id: 'card_account', verticals: ['photographer', 'dance-studio', 'beautician', 'generic'], path: '/admin/settings/payments' },
  { id: 'card_payments', verticals: ['photographer', 'dance-studio', 'beautician', 'generic'], path: '/admin/settings/payments' },
  { id: 'receipt_language', verticals: ['photographer', 'dance-studio', 'beautician', 'generic'], path: '/admin/finance/receipt-settings' },
  { id: 'business_details', verticals: ['photographer', 'dance-studio'], path: '/admin/settings' },
  { id: 'own_words', verticals: ['photographer', 'dance-studio'], path: '/admin/settings' },
  { id: 'ai_assistant_link', verticals: ['photographer', 'dance-studio'], path: '/admin/finance' },
  { id: 'ask_about_studio', verticals: ['photographer', 'dance-studio', 'beautician', 'generic'], path: '/admin/settings' },
];

/** The guides for one kind of business, in reading order. */
export function helpTopicsFor(vertical: string | null | undefined): HelpTopic[] {
  if (!vertical) return [];
  const id = safeVertical(vertical);
  return HELP_TOPICS.filter((topic) => topic.verticals.includes(id));
}
