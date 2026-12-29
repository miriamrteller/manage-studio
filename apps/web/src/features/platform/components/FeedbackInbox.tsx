import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bug, LifeBuoy, Lightbulb, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  FEEDBACK_KINDS,
  FEEDBACK_TABS,
  feedbackWaitsForOwner,
  HELP_ANSWER_SENDING,
  helpQuestionText,
  helpStage,
  MAX_HELP_ANSWER_CHARS,
  type FeedbackKind,
  type HelpStage,
} from '@shared/feedback';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  useDecideIdea,
  useFeedback,
  useSaveHelpAnswer,
  useSendHelpAnswer,
  useSetFeedbackStatus,
} from '../hooks/useFeedbackAdmin';
import {
  FEEDBACK_STATUSES,
  screenshotUrl,
  type FeedbackItem,
  type FeedbackStatus,
} from '../services/feedbackAdminService';
import { localeFor } from '@shared/format';
import { MAX_OWNER_NOTE_CHARS } from '@shared/ideas';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { ListSearchInput, NoSearchMatches } from '@/components/shared/table';
import { matchesSearch } from '@shared/nameSearch';

const KIND_ICONS: Record<FeedbackKind, LucideIcon> = { bug: Bug, idea: Lightbulb, help: LifeBuoy };

/** The Help tab in three parts, as drawn (24 Dec 2026): what needs the owner first. */
const HELP_SECTIONS: readonly HelpStage[] = ['ready', 'answering', 'answered'];

/**
 * /platform/feedback: every bug, idea and help request studios send, for the owner to triage.
 * One tab per kind, ideas first; each tab counts what waits for the owner (24 Dec 2026).
 * The Type filter stays beside the tabs, with All (owner rule: no place to do something is
 * removed without her say); the tabs and the filter are one choice.
 */
export function FeedbackInbox() {
  const { t, i18n } = useTranslation();
  const ids = useId();
  const [kind, setKind] = useState<FeedbackKind | ''>(FEEDBACK_TABS[0]);
  const [status, setStatus] = useState<FeedbackStatus | ''>('');
  const [search, setSearch] = useState('');
  const feedback = useFeedback();
  const all = feedback.data ?? [];
  // Search by name (the studio, who sent it) or the words sent, with whichever filter is on.
  const items = all.filter(
    (f) =>
      (!kind || f.kind === kind) &&
      (!status || f.status === status) &&
      matchesSearch(search, [f.studio_name, f.subdomain, f.sender_email, f.message]),
  );
  const waiting = (k: FeedbackKind) => all.filter((f) => f.kind === k && feedbackWaitsForOwner(f)).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t('platform_feedback.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('platform_feedback.intro')}</p>
      </div>

      <Tabs value={kind} onValueChange={(v) => setKind(v as FeedbackKind)}>
        <TabsList>
          {FEEDBACK_TABS.map((k) => {
            const n = waiting(k);
            return (
              <TabsTrigger key={k} value={k} className="inline-flex items-center gap-2">
                {t(`platform_feedback.tabs.${k}`)}
                {n > 0 && (
                  <span className="rounded-full bg-[var(--color-primary-ink)] px-2 text-xs text-white">
                    <span aria-hidden>{n}</span>
                    <span className="sr-only">{t('platform_feedback.waiting', { count: n })}</span>
                  </span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      <ListSearchInput id={`${ids}-search`} value={search} onChange={setSearch} placeholder={t('platform_feedback.search')} />

      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-kind`} className="text-sm font-medium">
            {t('platform_feedback.filter_kind')}
          </label>
          <select
            id={`${ids}-kind`}
            className="form-input"
            value={kind}
            onChange={(e) => setKind(e.target.value as FeedbackKind | '')}
          >
            <option value="">{t('platform_feedback.all')}</option>
            {FEEDBACK_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`platform_feedback.kinds.${k}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-status`} className="text-sm font-medium">
            {t('platform_feedback.filter_status')}
          </label>
          <select
            id={`${ids}-status`}
            className="form-input"
            value={status}
            onChange={(e) => setStatus(e.target.value as FeedbackStatus | '')}
          >
            <option value="">{t('platform_feedback.all')}</option>
            {FEEDBACK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`platform_feedback.statuses.${s}`)}
              </option>
            ))}
          </select>
        </div>
        {feedback.data && (
          <span className="text-sm text-muted-foreground" role="status">
            {t('platform_feedback.count', { count: items.length })}
          </span>
        )}
      </div>

      {feedback.isLoading && <p role="status">{t('common.loading')}</p>}
      {feedback.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t('platform_feedback.load_failed')}
        </p>
      )}
      {feedback.data && items.length === 0 && search.trim() !== '' && (
        <NoSearchMatches query={search} found={0} onClear={() => setSearch('')} />
      )}
      {feedback.data && items.length === 0 && search.trim() === '' && (
        <p className="rounded-lg border border-dashed border-border p-12 text-center text-sm text-muted-foreground">
          {t('platform_feedback.empty')}
        </p>
      )}

      {kind === 'help' ? (
        <>
          <p className="rounded-lg bg-muted px-4 py-3 text-sm">{t('platform_feedback.help.how')}</p>
          {HELP_SECTIONS.map((stage) => {
            const part = items.filter((f) => helpStage(f) === stage);
            if (!part.length) return null;
            const label = t(`platform_feedback.help.sections.${stage}`);
            return (
              <section key={stage} className="space-y-3">
                <h2 className="text-lg font-semibold">
                  {label} · {part.length}
                </h2>
                <ul className="space-y-3" aria-label={label}>
                  {part.map((item) => (
                    <FeedbackCard key={item.id} item={item} locale={i18n.language} />
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      ) : (
        <ul className="space-y-3" aria-label={kind ? t(`platform_feedback.tabs.${kind}`) : t('platform_feedback.all')}>
          {items.map((item) => (
            <FeedbackCard key={item.id} item={item} locale={i18n.language} />
          ))}
        </ul>
      )}
    </div>
  );
}

function FeedbackCard({ item, locale }: { item: FeedbackItem; locale: string }) {
  const { t } = useTranslation();
  const isReleased = useIsReleased();
  const statusId = useId();
  const setStatus = useSetFeedbackStatus();
  const [screenshotError, setScreenshotError] = useState(false);
  const Icon = KIND_ICONS[item.kind];
  const sent = new Date(item.created_at).toLocaleString(localeFor(locale), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // The tab opens on the tap itself (phones block tabs opened later), then gets the
  // one-minute private link.
  const openScreenshot = async () => {
    setScreenshotError(false);
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await screenshotUrl(item.screenshot_path!);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch {
      tab?.close();
      setScreenshotError(true);
    }
  };

  const facts: Array<[string, string | null]> = [
    [t('platform_feedback.studio'), item.subdomain ? `${item.studio_name} (${item.subdomain})` : item.studio_name],
    [t('platform_feedback.industry'), item.industry],
    [t('platform_feedback.page'), item.route],
    [t('platform_feedback.from'), item.sender_email],
    [t('platform_feedback.sent_at'), sent],
    [t('platform_feedback.studio_emailed'), isReleased('bug_emails') ? bugEmailsLine(item, locale, t) : null],
  ];

  return (
    <li className="rounded-lg border border-border bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-semibold">
          <Icon size={18} aria-hidden />
          {t(`platform_feedback.kinds.${item.kind}`)}
        </span>
        {item.idea_stage ? (
          <span className="rounded-full bg-muted px-3 py-1 text-sm font-medium">
            {t(`platform_feedback.idea_stages.${item.idea_stage}`)}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <label htmlFor={statusId} className="text-sm">
              {t('platform_feedback.status_for')}
            </label>
            <select
              id={statusId}
              className="form-input py-1"
              value={item.status}
              disabled={setStatus.isPending}
              onChange={(e) => setStatus.mutate({ id: item.id, status: e.target.value as FeedbackStatus })}
            >
              {FEEDBACK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`platform_feedback.statuses.${s}`)}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      <p className="mb-3 whitespace-pre-wrap break-words" dir="auto">
        {item.kind === 'help' ? helpQuestionText(item.message) : item.message}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="break-all" dir="auto">
                {v}
              </dd>
            </div>
          ))}
      </dl>
      {item.idea_stage && <IdeaPlanPanel item={item} />}
      {item.kind === 'help' && helpStage(item) === 'ready' && <HelpAnswerPanel item={item} />}
      {item.kind === 'help' && item.help_sent_at && (
        <p className="mt-3 text-sm text-muted-foreground">
          {t('platform_feedback.help.sent_on', {
            date: new Date(item.help_sent_at).toLocaleDateString(localeFor(locale), { dateStyle: 'medium' }),
          })}
        </p>
      )}
      {item.screenshot_path && (
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={openScreenshot}>
          {t('platform_feedback.screenshot')}
        </Button>
      )}
      <p role="alert" className="mt-2 text-sm text-red-700">
        {screenshotError ? t('platform_feedback.screenshot_failed') : ''}
        {setStatus.isError ? t('platform_feedback.status_failed') : ''}
      </p>
    </li>
  );
}

/**
 * A help question's answer, written from the code: Send answer, Edit answer, Reply by email,
 * Close without sending (as drawn, 24 Dec 2026). Send stays off until the owner says yes.
 */
function HelpAnswerPanel({ item }: { item: FeedbackItem }) {
  const { t } = useTranslation();
  const sendNoteId = useId();
  const send = useSendHelpAnswer();
  const close = useSetFeedbackStatus();
  const [editing, setEditing] = useState(false);
  const question = helpQuestionText(item.message).trim();
  const mailto = item.sender_email
    ? `mailto:${item.sender_email}?subject=${encodeURIComponent(t('platform_feedback.help.reply_subject'))}&body=${encodeURIComponent(
        `${item.help_answer ?? ''}\n\n> ${question}`,
      )}`
    : null;

  return (
    <div className="mt-3 space-y-3">
      {editing ? (
        <HelpAnswerEditor item={item} onClose={() => setEditing(false)} />
      ) : (
        <p className="whitespace-pre-wrap break-words rounded-md bg-muted p-3" dir="auto">
          {item.help_answer}
        </p>
      )}
      {item.help_fixed_note && (
        <p className="rounded-md bg-green-50 p-3 text-sm text-green-800" dir="auto">
          ✓ {t('platform_feedback.help.fixed', { note: item.help_fixed_note })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          disabled={!HELP_ANSWER_SENDING || send.isPending || editing}
          aria-describedby={sendNoteId}
          onClick={() => send.mutate(item.id)}
        >
          {t('platform_feedback.help.send')}
        </Button>
        {!editing && (
          <Button type="button" variant="outline" onClick={() => setEditing(true)}>
            {t('platform_feedback.help.edit')}
          </Button>
        )}
        {mailto && (
          <a
            href={mailto}
            className="inline-flex items-center rounded-md border border-[var(--border-hairline)] px-4 py-2 text-sm font-medium hover:bg-[var(--tint-primary-05)]"
          >
            {t('platform_feedback.help.reply')}
          </a>
        )}
        <Button
          type="button"
          variant="ghost"
          className="underline"
          disabled={close.isPending}
          onClick={() => close.mutate({ id: item.id, status: 'done' })}
        >
          {t('platform_feedback.help.close')}
        </Button>
      </div>
      <p id={sendNoteId} className="text-xs text-muted-foreground">
        {t(HELP_ANSWER_SENDING ? 'platform_feedback.help.send_note' : 'platform_feedback.help.send_off')}
      </p>
      <p role="alert" className="text-sm text-red-700">
        {send.isError || close.isError ? t('platform_feedback.decide_failed') : ''}
      </p>
    </div>
  );
}

/** The answer being edited. Mounted by "Edit answer", so it opens with the saved answer (or what was typed and never saved). */
function HelpAnswerEditor({ item, onClose }: { item: FeedbackItem; onClose: () => void }) {
  const { t } = useTranslation();
  const editId = useId();
  const save = useSaveHelpAnswer();
  const [draft, setDraft] = useState(item.help_answer ?? '');
  const kept = useKeptTyping({ key: `help-answer:${item.id}`, values: { draft }, restore: (v) => setDraft(v.draft) });
  return (
    <div className="space-y-2">
      <KeptTyping kept={kept} />
      <label htmlFor={editId} className="text-sm font-medium">
        {t('platform_feedback.help.answer')}
      </label>
      <Textarea
        id={editId}
        dir="auto"
        rows={6}
        maxLength={MAX_HELP_ANSWER_CHARS}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={save.isPending || !draft.trim()}
          onClick={() =>
            save.mutate(
              { id: item.id, answer: draft.trim() },
              {
                onSuccess: () => {
                  kept.done();
                  onClose();
                },
              },
            )
          }
        >
          {t('platform_feedback.help.save')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </div>
      {save.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t('platform_feedback.decide_failed')}
        </p>
      )}
    </div>
  );
}

/** What the studio was emailed about its bug: found (date), fixed (date). Null when nothing is planned. */
function bugEmailsLine(item: FeedbackItem, locale: string, t: (k: string, o?: Record<string, string>) => string): string | null {
  const b = item.bug_emails;
  if (!b) return null;
  const day = (at: string) => new Date(at).toLocaleDateString(localeFor(locale), { dateStyle: 'medium' });
  const parts = [
    b.confirmed_sent_at ? t('platform_feedback.bug_emails.found', { date: day(b.confirmed_sent_at) }) : null,
    b.fixed_sent_at ? t('platform_feedback.bug_emails.fixed', { date: day(b.fixed_sent_at) }) : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : t('platform_feedback.bug_emails.waiting');
}

/** A studio idea's plan and the owner's check; Build it / Not doing once the studio's version is final. */
function IdeaPlanPanel({ item }: { item: FeedbackItem }) {
  const { t } = useTranslation();
  const ids = useId();
  const decide = useDecideIdea();
  const plan = item.idea_plan;
  const [declining, setDeclining] = useState(false);
  // Prefilled with the plan's kind one-liner; she can change or clear it.
  const [note, setNote] = useState(plan?.decline_line ?? '');
  const final = item.idea_stage === 'with_owner';
  const kept = useKeptTyping({
    key: final && declining ? `idea-not-doing:${item.id}` : null,
    values: { note },
    restore: (v) => setNote(v.note),
  });
  // Before the studio's version is final only the stage shows (owner, 21 Dec 2026).
  if (item.idea_stage === 'drafting' || item.idea_stage === 'with_studio') return null;

  const fits = plan?.fit_counts ?? [];
  const facts: Array<[string, string]> = plan
    ? [
        [
          t('platform_feedback.helps'),
          fits.length
            ? fits.map((f) => t('platform_feedback.helps_item', { name: f.name, count: f.studios })).join(', ')
            : t('platform_feedback.only_this'),
        ],
        [t('platform_feedback.sensible'), plan.sensible ? t('common.yes') : t('common.no')],
        [t('platform_feedback.breaking'), plan.breaking ? `${t('common.yes')}. ${plan.breaking_note}` : t('common.no')],
        ...(plan.already ? [[t('platform_feedback.already'), plan.already] as [string, string]] : []),
        ...(plan.part_of ? [[t('platform_feedback.part_of'), plan.part_of] as [string, string]] : []),
        ...(plan.concerns ? [[t('platform_feedback.concerns'), plan.concerns] as [string, string]] : []),
        [
          t('platform_feedback.recommended'),
          `${plan.recommend === 'build' ? t('platform_feedback.rec_build') : t('platform_feedback.rec_not_doing')}. ${plan.reason}`,
        ],
      ]
    : [];

  return (
    <section className="mt-3 space-y-3 rounded-lg bg-muted/40 p-3" aria-labelledby={`${ids}-plan`}>
      <h3 id={`${ids}-plan`} className="text-sm font-semibold">
        {t('platform_feedback.plan')}
      </h3>
      {plan ? (
        <ul className="list-disc space-y-1 ps-5 text-sm" dir="auto">
          <li>{plan.what}</li>
          <li>{plan.where}</li>
          <li>{plan.todo}</li>
        </ul>
      ) : (
        <p className="text-sm">{t('platform_feedback.no_plan')}</p>
      )}
      {plan?.breaking && (
        <p role="note" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm font-medium">
          {t('platform_feedback.breaking')}: {plan.breaking_note}
        </p>
      )}
      {facts.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {item.idea_full_plan && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">{t('platform_feedback.full_plan')}</summary>
          <div className="mt-2 whitespace-pre-wrap break-words" dir="auto">
            {item.idea_full_plan}
          </div>
        </details>
      )}
      {item.idea_changes.length > 0 && (
        <div className="text-sm">
          <p className="text-muted-foreground">{t('platform_feedback.studio_changes')}</p>
          <ol className="list-decimal ps-5" dir="auto">
            {item.idea_changes.map((c, i) => (
              <li key={i} className="whitespace-pre-wrap break-words">
                {c}
              </li>
            ))}
          </ol>
        </div>
      )}
      {final && !declining && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={decide.isPending}
            onClick={() => decide.mutate({ id: item.id, decision: 'build' })}
          >
            {t('platform_feedback.build')}
          </Button>
          <Button type="button" variant="outline" disabled={decide.isPending} onClick={() => setDeclining(true)}>
            {t('platform_feedback.not_doing')}
          </Button>
        </div>
      )}
      {final && declining && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            decide.mutate({ id: item.id, decision: 'not_doing', note }, { onSuccess: kept.done });
          }}
        >
          <KeptTyping kept={kept} />
          <label htmlFor={`${ids}-note`} className="text-sm font-medium">
            {t('platform_feedback.note_label')}
          </label>
          <Textarea
            id={`${ids}-note`}
            value={note}
            maxLength={MAX_OWNER_NOTE_CHARS}
            rows={2}
            dir="auto"
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={decide.isPending}>
              {t('platform_feedback.send_not_doing')}
            </Button>
            <Button type="button" variant="outline" disabled={decide.isPending} onClick={() => setDeclining(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
      <p role="alert" className="text-sm text-red-700">
        {decide.isError ? t('platform_feedback.decide_failed') : ''}
      </p>
    </section>
  );
}
