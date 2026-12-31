/**
 * The register of promises (owner rule, 30 Dec 2026: "only ever write correct checked things.
 * Test it"). true-words-guard.test.ts reads it; see the note there.
 *
 * A line that says something can be changed later, any time or in Settings, or that it can't be
 * changed or undone, needs an entry in PROMISES naming the code that makes it true. Read that code
 * before you add or change an entry: the test can see that the code is there, not that you read it.
 */

/**
 * The code that makes a promise true: a file (from the repo root) and what must be in it, or the
 * database trigger or function that holds it (as the newest migration left it), and what its body says.
 */
export type Proof = { file: string; has: RegExp } | { database: string; has?: RegExp };

const SETTINGS = 'apps/web/src/features/settings/components';

/** What a person can really change after sign-up, and the code that saves it. */
export const CAN_CHANGE = {
  colours: { file: `${SETTINGS}/BrandingSettingsForm.tsx`, has: /primary_color: data\.primary_color/ },
  logo: { file: `${SETTINGS}/BrandingSettingsForm.tsx`, has: /'logo_url' : 'logo_dark_url'/ },
  legal_details: { file: `${SETTINGS}/LegalSettingsForm.tsx`, has: /legal_profile: clean/ },
  how_you_work: { file: 'apps/web/src/features/settings/lib/useSaveBusinessProfile.ts', has: /rpc\('set_business_profile'/ },
  extra_features: { file: `${SETTINGS}/StudioFeatureSettings.tsx`, has: /rpc\('set_feature_optout'/ },
  pay_ways: { file: 'apps/web/src/features/pay-direct/payDirectService.ts', has: /from\('tenant_pay_ways'\)/ },
  connect_payments: { file: `${SETTINGS}/PaymentSettingsForm.tsx`, has: /export function PaymentSettingsForm/ },
  studio_data_answers: { file: 'apps/web/src/features/assistant/askAboutStudio.ts', has: /rpc\('set_tenant_assistant_studio_data'/ },
  seasons: { file: 'apps/web/src/features/terms/service.ts', has: /static async create\(/ },
  own_consents: { file: 'apps/web/src/components/legal/PersonConsentPanel.tsx', has: /await recordConsents\(/ },
  message_choices: { file: 'apps/web/src/components/shared/ContactPreferencesEditor.tsx', has: /await updatePreferencesAsync\(/ },
  stop_our_emails: { file: 'supabase/functions/marketing-unsubscribe/index.ts', has: /studio_tips: false[\s\S]*granted: false/ },
  // The document follows business status on every save (owner, 31 Dec 2026).
  receipt_type: { database: 'document_types_follow_business_status', has: /osek_murshe/ },
  receipts_on: { file: `${SETTINGS}/InvoicingToggleForm.tsx`, has: /invoicing_provider: provider/ },
  receipt_comment: { file: 'apps/web/src/features/receipts/PaymentReceiptBox.tsx', has: /setComment/ },
  cards_on_or_off: { file: 'apps/web/src/features/pay-direct/useStudioCardSwitch.ts', has: /update\(\{ takes_cards: on \}\)/ },
  studio_tips: { file: 'apps/web/src/features/settings/services/studioTipsService.ts', has: /set_studio_tips/ },
  plan_card: { file: `${SETTINGS}/PlatformPlanSection.tsx`, has: /startCardChange\(/ },
  connect_own_ypay: { file: `${SETTINGS}/PaymentSettingsForm.tsx`, has: /invoicing_provider === 'ypay' \?/ },
  connect_own_takbull: { file: `${SETTINGS}/TakbullTestingForm.tsx`, has: /rpc\('save_tenant_takbull_credentials'/ },
  ai_link: { file: 'apps/web/src/features/finance-admin/agent/AgentLinkCard.tsx', has: /switchOff/ },
  // The gentle pause steps (owner, 31 Dec 2026): what pauses when, and that the rest keeps working.
  pause_steps: { file: 'packages/shared/src/platformPlan.ts', has: /PAUSE_STEP_DAYS = \{ newWork: 7, admin: 14, bookings: 28 \}[\s\S]*if \(t < Date\.parse\(steps\.newWork\)\) return 'unpaid'/ },
  pause_new_work: { file: 'apps/web/src/components/billing/planPause.tsx', has: /return newWorkPaused\(usePlanPause\(\)\.access\)/ },
} satisfies Record<string, Proof>;

/**
 * What can never be changed after sign-up (owner, 30 Dec 2026: "subdomain and invoicing provider";
 * the type of business is locked in the database). The first screen of sign-up must say so, in
 * every language, before anyone chooses.
 */
export const CANNOT_CHANGE = {
  business_type: { en: 'type of business', he: 'סוג העסק' },
  web_address: { en: 'web address', he: 'הכתובת באינטרנט' },
  invoicing_provider: { en: 'invoicing provider', he: 'ספק החשבוניות' },
} as const;

/** The texts at the top of sign-up, and of the owner's own "Set up a new studio". */
export const SIGN_UP_INTROS = ['self_serve.wizard_description', 'studio_setup.description'] as const;

/** Every line that promises a later change, or that there is none, and what makes it true. */
export const PROMISES: Readonly<Record<string, { checked: string; true_because: readonly (keyof typeof CAN_CHANGE | Proof)[] }>> = {
  'form.class.ongoing_term_note': { checked: '50af5d72', true_because: ['seasons'] },
  'pages.client_portal.photo_shop.terms': { checked: 'df8143d7', true_because: [{ database: 'job_photo_orders_follow_request', has: /'delivered'/ }] },
  'pages.people.delete_client.confirm': { checked: 'bfea26a4', true_because: [{ file: 'apps/web/src/features/people/service.ts', has: /rpc\('delete_client'/ }] },
  'pages.crm.leads.delete_confirm': { checked: '67f241be', true_because: [{ file: 'apps/web/src/features/crm/services/leadService.ts', has: /\.delete\(\{ count: 'exact' \}\)/ }] },
  'pages.students.cancel_enrolment_error_has_payment': { checked: 'ae0c32ac', true_because: [{ database: 'cancel_engagement', has: /already has payment/ }] },
  'pages.students.cancel_enrolment_error_invalid_status': { checked: '0602ba23', true_because: [{ file: 'apps/web/src/features/students/components/CancelEnrolmentDialog.tsx', has: /errorKey === 'invalid_status'/ }] },
  'pages.enrolment.notification_skip_hint': { checked: 'dd7c0db5', true_because: ['message_choices'] },
  'setup_guide.rows.payments.hint': { checked: '08805e71', true_because: ['pay_ways'] },
  'self_serve.wizard_description': { checked: '475792f4', true_because: ['colours', 'logo', 'legal_details', 'how_you_work'] },
  'studio_setup.description': { checked: '280d7258', true_because: ['colours', 'logo', 'legal_details', 'how_you_work'] },
  'studio_setup.address_help': { checked: 'bf5a79e9', true_because: [{ file: `${SETTINGS}/SchoolProfileForm.tsx`, has: /value=\{tenant\.subdomain\}\s+readOnly/ }] },
  'studio_setup.profile_hint': { checked: 'cc32cf83', true_because: ['how_you_work'] },
  'studio_setup.business_contact_hint': { checked: '2cd25cc1', true_because: ['legal_details'] },
  'studio_setup.look_hint': { checked: '7f0303e3', true_because: ['colours', 'logo'] },
  'studio_setup.logo_optional': { checked: '25773ada', true_because: ['logo'] },
  'studio_setup.logo_owner_later': { checked: '23b69966', true_because: ['logo'] },
  'studio_setup.type_fixed': { checked: '5592905c', true_because: [{ database: 'tenants_field_fixed' }] },
  'scheduling.book.refund_any_time': { checked: '9eb1f5c3', true_because: [{ file: 'supabase/functions/change-booking/index.ts', has: /refund_on_client_cancel/ }] },
  'scheduling.move.problem_not_changeable': { checked: '703cc3b0', true_because: [{ file: 'supabase/functions/change-booking/index.ts', has: /not_changeable/ }] },
  'settings.features.intro': { checked: 'a1bcd808', true_because: ['extra_features'] },
  'settings.business.field_fixed': { checked: '15e4efd3', true_because: [{ database: 'tenants_field_fixed' }] },
  'settings.sale_document.follows': { checked: 'b1cde132', true_because: ['legal_details', 'receipt_type'] },
  'settings.sale_document.no_status': { checked: 'd6b2eb6c', true_because: ['legal_details', 'receipt_type'] },
  'settings.payments.not_connected_note': { checked: 'd94b43ee', true_because: ['connect_payments'] },
  'settings.hub.subdomain_readonly': { checked: 'ec0e18dc', true_because: [{ file: `${SETTINGS}/SchoolProfileForm.tsx`, has: /value=\{tenant\.subdomain\}\s+readOnly/ }] },
  'settings.hub.studio_email_legal_error': { checked: '391da6df', true_because: ['legal_details'] },
  'legal.pack.no_insurance_reminder': { checked: '22d723cd', true_because: ['legal_details'] },
  'legal.consents.photo_hint': { checked: '0cd55130', true_because: ['own_consents'] },
  'legal.consents.portal_hint': { checked: '17256fc4', true_because: ['own_consents', 'stop_our_emails'] },
  'legal.security.access_help': { checked: 'bcbb0d85', true_because: [{ database: 'platform_access_log_protect' }, { database: 'log_platform_change', has: /auth\.uid\(\)/ }] },
  'skins.id_hint': { checked: '454b1b91', true_because: [{ file: 'apps/web/src/features/skins/SkinsPage.tsx', has: /\{isNew && \(\s*<div className="space-y-1">\s*<label htmlFor=\{field\('id'\)\}/ }] },
  'help.topics.card_payments.notes.3': { checked: 'b13e7021', true_because: ['connect_payments'] },
  'assistant.studio.turn_on_note': { checked: 'c70434ca', true_because: ['studio_data_answers'] },
  'whats_new.items.ai_assistant_link.body': { checked: '839a23e4', true_because: ['ai_link'] },
  // The records switch is read by the server on every question, so off stops it at once.
  'help.topics.ask_about_studio.steps.4': { checked: '1a99afd4', true_because: [{ file: 'apps/web/src/features/assistant/AskAboutStudioSetting.tsx', has: /onCheckedChange=\{\(on\) => studio\.save\.mutate\(on\)\}/ }, { file: 'supabase/functions/assistant-chat/index.ts', has: /assistant_studio_data/ }] },
  'whats_new.items.ask_opalswift_every_studio.body': { checked: 'f068f7f7', true_because: [{ file: 'apps/web/src/features/settings/components/StudioFeatureSettings.tsx', has: /<AskAboutStudioSetting \/>/ }] },
  'errors.in_use': { checked: 'b52bd043', true_because: [{ file: 'apps/web/src/lib/userError.ts', has: /foreign key/ }] },
  'pages.families.data_retention_note': { checked: '271ea97b', true_because: [{ database: 'delete_client', has: /class_card/ }] },
  'pages.crm.leads.delete_blocked_converted': { checked: '4571669e', true_because: [{ file: 'apps/web/src/features/crm/services/leadService.ts', has: /LeadDeleteBlock = 'converted'/ }] },
  'pages.jobs.status_auto_hint': { checked: '14c68fdc', true_because: [{ file: 'apps/web/src/features/jobs/components/JobDetailsForm.tsx', has: /updateDetails\(\{ job_status: status/ }] },
  'photographer:pages.jobs.status_auto_hint': { checked: '2fbc9aa9', true_because: [{ file: 'apps/web/src/features/jobs/components/JobDetailsForm.tsx', has: /updateDetails\(\{ job_status: status/ }] },
  'scheduling.diary.not_used': { checked: 'cc10334c', true_because: ['how_you_work', 'extra_features'] },
  'finance.import.undo_confirm': { checked: 'ae25646c', true_because: [{ database: 'undo_finance_import' }] },
  'finance.import.receipts.off_link': { checked: '851ff56a', true_because: ['receipts_on'] },
  'finance.receipt_settings.intro': { checked: '6bbb740e', true_because: ['receipt_comment'] },
  'settings.takbull.receipts.logo_none': { checked: 'cdeb3b87', true_because: ['logo'] },
  'settings.invoicing.none_note': { checked: 'ce04f8c0', true_because: ['receipts_on'] },
  'legal.pack.details_missing_later': { checked: '60279a4c', true_because: ['legal_details'] },
  'whats_new.items.own_pay_ways.body': { checked: '79df5648', true_because: ['pay_ways'] },
  'whats_new.items.card_switch.body': { checked: 'a21b4127', true_because: ['cards_on_or_off'] },
  'whats_new.items.own_words.body': { checked: 'd2695df5', true_because: ['how_you_work'] },
  'whats_new.items.studio_tips.body': { checked: '0d47bb62', true_because: ['studio_tips'] },
  'errors.invoicing_locked': { checked: 'd4b0041a', true_because: [{ database: 'guard_invoicing_software', has: /invoicing_software_locked/ }] },
  'settings.invoicing_toggle.locked': { checked: '3546d95b', true_because: [{ database: 'guard_invoicing_software', has: /invoicing_software_locked/ }] },
  'card_payments.invoicing.hint': { checked: 'f3e29f82', true_because: [{ database: 'guard_invoicing_software', has: /invoicing_software_locked/ }] },
  'card_payments.invoicing.ypay_next': { checked: '66b6a315', true_because: ['connect_own_ypay'] },
  'card_payments.invoicing.takbull_next': { checked: '1461f671', true_because: ['connect_own_takbull'] },
  'card_payments.form.not_registered': { checked: '6929343a', true_because: ['legal_details'] },
  'shared:platform.trial.ended_2': { checked: '1a578a64', true_because: ['pause_steps', 'pause_new_work'] },
  'shared:platform.pause.stopped_body': { checked: 'f0a8592a', true_because: ['pause_steps', 'pause_new_work'] },
  'website:index.html: With the Tax Authority, you add VAT and ': { checked: '60fb4c02', true_because: ['legal_details', 'receipt_type'] },
  'shared:signup_lead.news_consent': { checked: '2fb36049', true_because: ['stop_our_emails'] },
};

/** Lines another open build is replacing. Take a line off this list as soon as that build is in. */
export const BEING_REPLACED: Readonly<Record<string, string>> = {
};

/** Menus of other companies' sites (SmugMug, Wix, Instagram …): their names, not ours. */
export const OTHER_MENUS = [
  /^pages\.crm\.(first_leads\.hint_|get_leads\.howto_)/,
  /^pages\.jobs\.photo_shop\.source\.item\./,
  /^settings\.custom_domain\.providers\./,
  /^settings\.takbull\.receipts\.(logo_2|top_hint|design_hint)$/,
  /^finance\.import\.google_sheets_hint$/,
  /^lead_share\.website_steps\./,
  /^help\.topics\.ai_assistant_link\.steps\.3$/,
];

/** Arrows that show an order or a change, not where to press. */
export const NOT_A_PLACE = [/^pages\.crm\.help\.stages_steps\.0$/];

/** What is inside a page, below its tab: page's label key → the label keys inside it. */
export const INSIDE: Readonly<Record<string, readonly string[]>> = {
  'nav.messages': ['pages.notifications.tab_compose', 'pages.notifications.tab_reminders', 'pages.notifications.tab_history'],
  'finance.payments.title': ['finance.todo.tab_receipts', 'finance.todo.tab_record'],
  'nav.tab.diary': ['scheduling.diary2.settings'],
  'nav.jobs': ['pages.jobs.tabs.client'],
  'nav.photo_shop': ['photo_shop_admin.tabs.overview', 'photo_shop_admin.tabs.orders', 'photo_shop_admin.tabs.prices', 'photo_shop_admin.tabs.smugmug', 'photo_shop_admin.tabs.preview'],
  'pages.portal.account_settings': ['pages.portal.my_details'],
  'settings.tabs.security': ['legal.security.access_heading'],
  'settings.tabs.payment': ['settings.platform_plan.title'],
};
