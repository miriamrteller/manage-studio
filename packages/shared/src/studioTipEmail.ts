/**
 * OpalSwift's how-to emails to its studios as they are sent (owner, 29 Dec 2026): the same words
 * for the job, the owner's preview and "Send me a test". When each goes: studioTips.ts. Pure.
 */
import { copyIn, copyList } from './i18n/copy.js';
import type { Language } from './i18n/languages.js';
import { emailPageShell, escapeHtml, type BuiltEmail } from './leadShare.js';
import { OPALSWIFT_CONTACT_EMAIL } from './poweredBy.js';
import { ROW_MINUTES, setupRowPath, type SetupRowId } from './setupChecklist.js';
import type { StudioTip } from './studioTips.js';

/** Steps for the owner's preview and test of "What's left to set up". */
export const EXAMPLE_STEPS_LEFT: ReadonlyArray<{ id: SetupRowId; key: string }> = [
  { id: 'payments', key: 'payments' },
  { id: 'legal', key: 'legal_general' },
  { id: 'leads', key: 'leads' },
];

/** The pages an email can link to, by the name used in its wording: [your form](form). */
function tipLinks(base: string): Record<string, string> {
  return {
    form: `${base}/inquire`,
    leads: `${base}/admin/leads`,
    lead_forms: `${base}/admin/leads/get`,
    import: `${base}/admin/import`,
    import_guide: `${base}/admin/help#help-import`,
    setup_guide: `${base}/admin?guide=open`,
    online_payments: `${base}${setupRowPath('payments')}`,
    card_guide: `${base}/admin/help#help-card_payments`,
  };
}

/** "What's left to set up" names this many steps; the rest wait in the guide. */
const MAX_STEPS_SHOWN = 5;

const LINK = /\[([^\]]+)\]\((\w+)\)/g;
const BOLD = /\*\*([^*]+)\*\*/g;

/** One line of wording as HTML: escaped, then **bold** and [words](page). */
export function lineHtml(line: string, links: Record<string, string>): string {
  return escapeHtml(line)
    .replace(LINK, (words: string, label: string, page: string) =>
      links[page] ? `<a href="${escapeHtml(links[page])}" style="color:#4A58E8">${label}</a>` : words)
    .replace(BOLD, '<b>$1</b>');
}

/** The same line as plain text, with each address in brackets after its words. */
export function lineText(line: string, links: Record<string, string>): string {
  return line
    .replace(LINK, (words: string, label: string, page: string) => (links[page] ? `${label} (${links[page]})` : words))
    .replace(BOLD, '$1');
}

/** The email, in one language, with this studio's own links. */
export function studioTipEmail(input: {
  tip: StudioTip;
  lang: Language;
  recipientName?: string | null;
  /** The studio's own address, without a trailing slash. */
  baseUrl: string;
  /** Turns these emails off for the studio in one click. */
  stopUrl: string;
  /** For "What's left to set up": the studio's own steps. */
  stepsLeft?: ReadonlyArray<{ id: SetupRowId; key: string }>;
}): BuiltEmail {
  const { tip, lang } = input;
  const t = copyIn(lang);
  const links: Record<string, string> = tipLinks(input.baseUrl);
  const first = input.recipientName?.trim().split(/\s+/)[0];
  const greeting = first ? t('studio_tips.greeting_named', { name: first }) : t('studio_tips.greeting');
  const intro = t(`studio_tips.${tip}.intro`);
  const steps = copyList(lang, `studio_tips.${tip}.steps`);
  const left = input.stepsLeft ?? [];
  const places =
    tip === 'setup_left'
      ? left.slice(0, MAX_STEPS_SHOWN).map(({ id, key }) => {
          links[id] = `${input.baseUrl}${setupRowPath(id)}`;
          return t('studio_tips.setup_left.step', { step: `[${t(`studio_tips.setup_left.rows.${key}`)}](${id})`, time: t('studio_tips.setup_left.minutes', { count: ROW_MINUTES[id] }) });
        })
      : copyList(lang, `studio_tips.${tip}.places`);
  const more = tip === 'setup_left' ? left.length - places.length : 0;
  const after = [...(more > 0 ? [t('studio_tips.setup_left.more', { count: more })] : []), ...copyList(lang, `studio_tips.${tip}.after`)];
  const closing = t(tip === 'setup_left' ? 'studio_tips.setup_left.closing' : 'studio_tips.closing');
  const signature = t('studio_tips.signature');
  const stop = t('studio_tips.stop');

  const p = (line: string) => `<p>${lineHtml(line, links)}</p>`;
  const list = (tag: 'ol' | 'ul', lines: string[]) =>
    `<${tag} style="margin:0 0 12px;padding-inline-start:24px">${lines.map((l) => `<li style="margin:0 0 6px">${lineHtml(l, links)}</li>`).join('')}</${tag}>`;
  const html = emailPageShell(
    lang,
    `<p>${escapeHtml(greeting)}</p>${p(intro)}${steps.length ? list('ol', steps) : ''}${places.length ? list('ul', places) : ''}${after.map(p).join('')}${p(closing)}<p>${escapeHtml(signature)}</p>` +
      `<p style="border-top:1px solid #E5E7EB;padding-top:12px;font-size:13px;color:#4B5563"><bdi>OpalSwift</bdi> · <bdi>${OPALSWIFT_CONTACT_EMAIL}</bdi> · ` +
      `<a href="${escapeHtml(input.stopUrl)}" style="color:#4B5563">${escapeHtml(stop)}</a></p>`,
  );
  const text =
    [
      greeting,
      lineText(intro, links),
      steps.map((l, i) => `${i + 1}. ${lineText(l, links)}`).join('\n'),
      places.map((l) => `• ${lineText(l, links)}`).join('\n'),
      ...after.map((l) => lineText(l, links)),
      closing,
      signature,
      `OpalSwift · ${OPALSWIFT_CONTACT_EMAIL}\n${stop}: ${input.stopUrl}`,
    ]
      .filter(Boolean)
      .join('\n\n') + '\n';
  return { subject: t(`studio_tips.${tip}.subject`, { count: left.length }), html, text };
}
