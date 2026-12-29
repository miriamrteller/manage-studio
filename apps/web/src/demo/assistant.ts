/**
 * Ask OpalSwift in the example studios (owner yes, 26 Dec 2026): no AI. Nothing a visitor
 * types leaves the browser. The question is matched against a few example questions:
 *
 * - questions about the studio's records (who owes, money in, one client's payments or
 *   contact details) become the same lookups the live AI chooses; the app then answers
 *   them itself from the made-up data, exactly as in a real studio;
 * - a few "how do I…" questions open the matching help guide;
 * - anything else gets "This example only knows a few questions. Try one of these:" with a
 *   short list of questions it does know.
 *
 * Only questions the live version answers are matched (packages/shared/src/studioLookups.ts).
 */
import type { AssistantReply } from '@shared/assistantReply';
import type { LookupPeriod, StudioLookupKind } from '@shared/studioLookups';
import { HELP_TOPICS } from '@/features/help/helpTopics';
import type { Language } from '@shared/i18n/languages';
import i18n from '@/i18n/i18n';
import { BASE_NAMESPACE } from '@/i18n/verticalNamespace';
import type { DemoContext, FunctionHandler, Row } from './fakeSupabase';

/** Unknown questions: the examples it offers ({paid} and {contact} are clients of the example studio). */
const NOT_KNOWN = {
  en: {
    intro: 'This example only knows a few questions. Try one of these:',
    records: ['Who still owes me money?', 'How much came in this month?', 'Has {paid} paid?', "What are {contact}'s contact details?"],
    howTo: { 'dance-studio': ['How do I record a payment?', 'How do I enrol a pupil?'], photographer: ['How do I send a quote?', 'How do I send a gallery?'] },
  },
  he: {
    intro: 'הדוגמה הזו מכירה רק כמה שאלות. נסו אחת מאלה:',
    records: ['מי עדיין חייב לי כסף?', 'כמה כסף נכנס החודש?', 'מה מצב התשלומים של {paid}?', 'מה פרטי הקשר של {contact}?'],
    howTo: { 'dance-studio': ['איך רושמים תשלום?', 'איך רושמים תלמידה לחוג?'], photographer: ['איך שולחים הצעת מחיר?', 'איך שולחים גלריה?'] },
  },
} as const;

/** Wording that differs in the example studio: no AI here, and nothing leaves the page. */
export const DEMO_ASSISTANT_WORDS: Partial<Record<Language, Record<string, string>>> = {
  en: {
    'assistant.ai_notice': "Example answers from a made-up studio. There's no AI here, and nothing you type leaves this page.",
    'assistant.studio.notice_on': "You can also ask about this example studio's records, such as who owes money or what a client paid.",
  },
  he: {
    'assistant.ai_notice': 'תשובות לדוגמה מסטודיו מומצא. אין כאן AI, ושום דבר ממה שמקלידים לא יוצא מהעמוד הזה.',
    'assistant.studio.notice_on': 'אפשר לשאול גם על הנתונים של סטודיו הדוגמה, למשל מי חייב כסף או כמה שילם לקוח.',
  },
};

/** "How do I…" words → help guide, first match wins; only guides for the studio's kind of business are used. */
const GUIDE_WORDS: { words: RegExp; ids: string[] }[] = [
  { words: /record|cash|payment|paid|pay\b|תשלום|מזומן|שולם/i, ids: ['class_payments', 'payments'] },
  { words: /enrol|register|sign.?up|הרשמה|לרשום תלמיד|רושמים תלמיד|נרשם|לחוג/i, ids: ['enrol_student', 'parents_enrol'] },
  { words: /quote|price offer|הצעת מחיר|הצעה/i, ids: ['quotes'] },
  { words: /gallery|photos|גלריה|תמונות/i, ids: ['send_gallery', 'check_gallery'] },
  { words: /discount|sibling|הנחה|אחים/i, ids: ['class_discounts'] },
  { words: /new class|add a class|timetable|חוג חדש|שיעור חדש|מערכת שעות/i, ids: ['new_class'] },
  { words: /teacher|מורה|מורים/i, ids: ['teachers'] },
  { words: /email|message|reminder|מייל|הודעה|תזכורת/i, ids: ['class_emails', 'automatic_emails', 'notifications'] },
  { words: /import|spreadsheet|excel|ייבוא|אקסל|גיליון/i, ids: ['import_clients', 'import_sheets'] },
  { words: /package|חבילה|חבילות/i, ids: ['packages'] },
];

const LAST_MONTH = /last month|previous month|חודש שעבר|בחודש הקודם/i;
const WHO_OWES = /\bowe|owing|debt|unpaid|haven'?t paid|חייב|חייבים|חוב|לא שילמו|לא שילם/i;
const INCOME = /came in|come in|income|earn|made|revenue|takings|how much money|הכנסות|נכנס|הרווחתי|כמה כסף/i;
const CONTACT = /phone|number|email|contact|reach|טלפון|מספר|מייל|אימייל|קשר/i;
const PERSON_MONEY = /paid|pay|owe|payment|money|balance|שילם|שילמה|חייב|תשלומ|תשלום|כסף|יתרה/i;

function reply(partial: Partial<AssistantReply>): AssistantReply {
  return { answer: '', guideIds: [], showMe: null, openPage: null, unknown: false, unknownReason: null, prefill: null, lookup: null, ...partial };
}

function lookup(kind: StudioLookupKind, person: number | null, period: LookupPeriod): AssistantReply {
  return reply({ lookup: { kind, person, period } });
}

/** The studio's kind of business, for picking help guides. */
function vertical(ctx: DemoContext): string {
  const tenant = (ctx.db.tenants ?? [])[0] as Row | undefined;
  return String(tenant?.skin ?? '');
}

/** Clients of the example studio, by full name, for the example questions: one who has paid, one with contact details. */
export interface ExampleClients {
  paid: string | null;
  contact: string | null;
}

function exampleClients(ctx: DemoContext): ExampleClients {
  const people = (ctx.db.people ?? []).filter((p) => String(p.name ?? '').trim().split(/\s+/).length === 2);
  const payers = new Set((ctx.db.payments ?? []).filter((p) => p.status === 'succeeded').map((p) => p.person_id));
  const contact = people.find((p) => typeof p.email === 'string' && p.email.length > 0);
  const paid = people.find((p) => payers.has(p.id));
  return { paid: paid ? String(paid.name) : null, contact: contact ? String(contact.name) : null };
}

/** The example answer to one question (exported for its test). */
export function exampleAnswer(
  question: string,
  opts: {
    studioData: boolean;
    language: string;
    vertical: string;
    clients?: ExampleClients;
    summary: (guideId: string) => string;
  },
): AssistantReply {
  const q = question.trim();
  const period: LookupPeriod = LAST_MONTH.test(q) ? 'last_month' : 'this_month';
  const person = /\[person (\d+)\]/i.exec(q);

  // One client's money or contact details needs the app to have swapped their name for
  // "[person N]", which it does only once "Ask about your studio" is on. Who owes and money in
  // need no name, so the example always answers them: every example studio, even one with no
  // help guides yet (beauty), then has questions it can answer.
  if (person && opts.studioData) {
    const n = Number(person[1]);
    if (CONTACT.test(q)) return lookup('contact', n, period);
    if (PERSON_MONEY.test(q)) return lookup('person_money', n, period);
  } else if (!person) {
    if (WHO_OWES.test(q)) return lookup('who_owes', null, period);
    if (INCOME.test(q)) return lookup('income', null, period);
  }

  const guides = new Set(HELP_TOPICS.filter((t) => t.verticals.some((v) => v === opts.vertical)).map((t) => t.id));
  for (const { words, ids } of GUIDE_WORDS) {
    if (!words.test(q)) continue;
    const id = ids.find((x) => guides.has(x));
    if (id) return reply({ answer: opts.summary(id), guideIds: [id], showMe: id });
  }

  const words = NOT_KNOWN[opts.language as keyof typeof NOT_KNOWN] ?? NOT_KNOWN.en;
  return reply({ answer: words.intro, suggestions: exampleQuestions(opts) });
}

/**
 * The questions this example studio can answer, offered as buttons under "Try one of these".
 * Every one is answered by exampleAnswer (assistant.test.ts checks it for each example studio).
 */
export function exampleQuestions(opts: { studioData: boolean; language: string; vertical: string; clients?: ExampleClients }): string[] {
  const words = NOT_KNOWN[opts.language as keyof typeof NOT_KNOWN] ?? NOT_KNOWN.en;
  const howTo: readonly string[] = (words.howTo as Record<string, readonly string[]>)[opts.vertical] ?? [];
  const names: Record<string, string | null | undefined> = { paid: opts.clients?.paid, contact: opts.clients?.contact };
  const records = words.records.flatMap((e) => {
    const slot = /\{(\w+)\}/.exec(e)?.[1];
    if (!slot) return [e];
    const name = names[slot];
    // A question about one client only works once the app swaps names (studioData).
    return name && opts.studioData ? [e.replace(`{${slot}}`, name)] : [];
  });
  return [...records, ...howTo];
}

export const assistantFunctions: Record<string, FunctionHandler> = {
  'assistant-chat': (body, ctx) => ({
    ok: true,
    reply: exampleAnswer(String(body.question ?? ''), {
      studioData: body.studio_data === true,
      language: String(body.language ?? 'en'),
      vertical: vertical(ctx),
      clients: exampleClients(ctx),
      summary: (id) => i18n.t(`help.topics.${id}.summary`, { lng: String(body.language ?? 'en') }),
    }),
    // The example never runs out of questions.
    remaining: null,
  }),
};

/** Puts the example studio's Ask OpalSwift wording in, and again whenever a language's wording loads. */
export function applyDemoAssistantWords(): void {
  const apply = () => {
    for (const [lng, words] of Object.entries(DEMO_ASSISTANT_WORDS)) {
      if (words && i18n.hasResourceBundle(lng, BASE_NAMESPACE)) i18n.addResources(lng, BASE_NAMESPACE, words);
    }
  };
  apply();
  i18n.on('loaded', apply);
  i18n.on('initialized', apply);
}
