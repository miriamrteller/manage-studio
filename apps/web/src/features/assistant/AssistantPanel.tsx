import { useEffect, useRef, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import { localStore } from '@/lib/browserStorage';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { MessageCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AssistantPrefill, AssistantReply } from '@shared/assistantReply';
import { askAssistant, askToLookFurther, type AssistantTurn } from './askAssistant';
import type { AssistantExchange } from './AssistantContext';
import { useAssistantMenu } from './useAssistantMenu';
import { languageOf, type Language } from '@shared/i18n/languages';
import { removeClientNames, type LookupPeriod, type StudioLookup, type StudioLookupKind } from '@shared/studioLookups';
import { useTenant } from '@/hooks/useTenant';
import { useAskAboutStudio, useStudioLookups, useStudioPeopleNames } from './askAboutStudio';
import { LookupAnswer } from './LookupAnswer';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

/** Looks further, in how OpalSwift works, when no guide answers (owner yes, 31 Dec 2026). */
const LOOK_FURTHER_RELEASE = 'ask_opalswift_looks_further';

const MAX_QUESTION_CHARS = 1000;

interface AssistantPanelProps {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  exchanges: AssistantExchange[];
  setExchanges: Dispatch<SetStateAction<AssistantExchange[]>>;
  onShowMe: (guideId: string) => void;
}

/**
 * Earlier questions and answers, for follow-ups ("and then?"). Errors are left out. A question
 * goes as it was sent (names swapped), and an answer from the studio's records only as which
 * lookup ran: the records themselves are never sent.
 */
export function historyOf(exchanges: AssistantExchange[]): AssistantTurn[] {
  return exchanges.flatMap((x): AssistantTurn[] => {
    if (!x.result?.ok) return [];
    const { reply } = x.result;
    const answer = reply.lookup
      ? `(Looked up: ${reply.lookup.kind}${reply.lookup.person ? `, [person ${reply.lookup.person}]` : ''}.)`
      : reply.answer;
    return [{ role: 'user', text: x.sent ?? x.question }, { role: 'assistant', text: answer }];
  });
}

/** A suggested question runs its lookup straight away: no AI, nothing sent, not counted. */
function suggestedReply(kind: StudioLookupKind, period: LookupPeriod): AssistantReply {
  const lookup: StudioLookup = { kind, person: null, period };
  return { answer: '', guideIds: [], showMe: null, openPage: null, unknown: false, unknownReason: null, prefill: null, lookup };
}

const SUGGESTED: { kind: StudioLookupKind; period: LookupPeriod; label: string }[] = [
  { kind: 'who_owes', period: 'this_month', label: 'assistant.studio.chip_who_owes' },
  { kind: 'income', period: 'this_month', label: 'assistant.studio.chip_income' },
  { kind: 'booked', period: 'today', label: 'assistant.studio.chip_booked_today' },
  { kind: 'quotes_waiting', period: 'this_month', label: 'assistant.studio.chip_quotes_waiting' },
];

const NOT_NOW_KEY = 'opalswift.assistant.studio_not_now';

function readNotNow(tenantId: string | undefined): boolean {
  return !!tenantId && localStore.getItem(NOT_NOW_KEY) === tenantId;
}

/** Where "Fill it in for me" goes, and the router state that page reads. */
export function prefillTarget(prefill: AssistantPrefill): { path: string; state: Record<string, unknown> } {
  if (prefill.kind === 'package') {
    const { kind: _kind, ...newPackage } = prefill;
    return { path: '/admin/bookings/packages', state: { newPackage } };
  }
  const { kind: _kind, ...newShoot } = prefill;
  return { path: '/admin/projects', state: { newShoot } };
}

/**
 * The "Ask OpalSwift" button and panel. Answers come from the help guides and the
 * wording of the app's pages;
 * nothing here saves anything. "Fill it in for me" opens the form with the details
 * filled in, and the admin checks it and presses Save or Create themself.
 */
export function AssistantPanel({ isOpen, onOpen, onClose, exchanges, setExchanges, onShowMe }: AssistantPanelProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [filledIn, setFilledIn] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const menu = useAssistantMenu();
  const tenant = useTenant();
  const studio = useAskAboutStudio();
  const isReleased = useIsReleased();
  const names = useStudioPeopleNames(studio.on);
  const studioLookups = useStudioLookups();
  // Names are taken out in the browser, so a question about the studio waits for the list.
  const studioReady = studio.on && !!names.data;
  const [notNow, setNotNow] = useState(() => readNotNow(tenant?.id));

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [exchanges.length, busy]);

  const language: Language = languageOf(i18n.language);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    await ask(question);
  };

  /** Asks a question: typed in the box, or pressed as a suggested question under an answer. */
  const ask = async (raw: string) => {
    const text = raw.trim().slice(0, MAX_QUESTION_CHARS);
    if (!text || busy) return;
    const id = Date.now();
    const history = historyOf(exchanges);
    // "Ask about your studio": swap the clients' names we recognise before anything is sent.
    const earlierRefs = [...exchanges].reverse().find((x) => x.refs)?.refs ?? [];
    const removed = studioReady ? removeClientNames(text, names.data ?? [], earlierRefs) : null;
    const sent = removed?.text ?? text;
    setExchanges((prev) => [...prev, { id, question: text, sent, refs: removed?.refs, result: null }]);
    setQuestion('');
    setFilledIn(false);
    setBusy(true);
    const result = await askAssistant({
      question: sent,
      language,
      route: location.pathname,
      history,
      menu,
      studioData: studioReady,
      lookups: studioLookups,
    });
    const looking = result.ok && result.reply.canLookFurther === true && isReleased(LOOK_FURTHER_RELEASE);
    setExchanges((prev) => prev.map((x) => (x.id === id ? { ...x, result, looking } : x)));
    if (result.ok && result.remaining !== null) setRemaining(result.remaining);
    if (!result.ok && result.code === 'daily_limit') setRemaining(0);
    if (looking) {
      // Not in the guides: look further, in how OpalSwift works. If nothing turns up, the
      // first answer stands ("noted so a guide gets written").
      const further = await askToLookFurther({ question: sent, language, route: location.pathname, menu });
      setExchanges((prev) =>
        prev.map((x) =>
          x.id === id ? { ...x, looking: false, result: further && x.result?.ok ? { ...x.result, reply: further } : x.result } : x,
        ),
      );
    }
    setBusy(false);
  };

  const runSuggested = (kind: StudioLookupKind, period: LookupPeriod, label: string) => {
    setExchanges((prev) => [
      ...prev,
      { id: Date.now(), question: t(label), refs: [], result: { ok: true, reply: suggestedReply(kind, period), remaining: null } },
    ]);
  };

  const dismissStudio = () => {
    setNotNow(true);
    // In private mode it is kept for this visit only, which is fine.
    if (tenant?.id) localStore.setItem(NOT_NOW_KEY, tenant.id);
  };

  const suggestions = (
    <div className="flex flex-wrap gap-1">
      {SUGGESTED.filter((s) => studioLookups.includes(s.kind)).map((s) => (
        <button
          key={s.kind}
          type="button"
          className="rounded-full border bg-white px-3 py-1 text-xs hover:bg-gray-50"
          onClick={() => runSuggested(s.kind, s.period, s.label)}
        >
          {t(s.label)}
        </button>
      ))}
    </div>
  );

  const fillIn = (prefill: AssistantPrefill) => {
    const target = prefillTarget(prefill);
    navigate(target.path, { state: target.state });
    setFilledIn(true);
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="fixed bottom-4 end-4 z-40 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-on-primary shadow-lg focus-visible:outline-2 outline-offset-2 print:hidden"
      >
        <MessageCircle className="h-5 w-5" aria-hidden="true" />
        <span>{t('assistant.button')}</span>
      </button>
    );
  }

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="assistant-title"
      className="fixed bottom-4 end-4 z-40 flex max-h-[min(36rem,calc(100vh-2rem))] w-[min(24rem,calc(100vw-2rem))] flex-col rounded-lg border bg-white text-gray-900 shadow-xl print:hidden"
    >
      <header className="flex items-start justify-between gap-2 border-b p-3">
        <div className="space-y-1">
          <h2 id="assistant-title" className="font-semibold">{t('assistant.title')}</h2>
          <p className="text-xs text-gray-600">{t('assistant.ai_notice')}</p>
          <p className="text-xs text-gray-600">{t('assistant.sensitive_notice')}</p>
          {studio.on && <p className="text-xs text-gray-600">{t('assistant.studio.notice_on')}</p>}
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 hover:bg-gray-100" aria-label={t('assistant.close')}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-3" aria-live="polite">
        {studio.available && !studio.on && !studio.isLoading && !notNow && (
          <div className="space-y-2 rounded-lg border-2 border-primary p-3 text-sm">
            <p className="font-semibold">{t('assistant.studio.turn_on_title')}</p>
            <p>{t('assistant.studio.turn_on_body')}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="primary" onClick={() => studio.save.mutate(true)} isLoading={studio.save.isPending}>
                {t('assistant.studio.turn_on')}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={dismissStudio}>
                {t('assistant.studio.not_now')}
              </Button>
            </div>
            <p className="text-xs text-gray-600">{t('assistant.studio.turn_on_note')}</p>
            {studio.save.isError && (
              <p role="alert" className="text-xs text-red-700">{t('settings.features.save_failed')}</p>
            )}
          </div>
        )}
        {exchanges.length === 0 && <p className="text-sm text-gray-600">{t('assistant.empty')}</p>}
        {exchanges.length === 0 && studio.on && (
          <div className="space-y-1">
            <p className="text-xs text-gray-600">{t('assistant.studio.try')}</p>
            {suggestions}
          </div>
        )}
        {exchanges.map((x) => (
          <div key={x.id} className="space-y-2">
            <p className="ms-8 rounded-lg bg-gray-100 p-2 text-sm" dir="auto">
              <span className="sr-only">{t('assistant.you')}: </span>
              {x.question}
            </p>
            {x.result === null ? (
              <p className="text-sm text-gray-600">{t('assistant.asking')}</p>
            ) : x.looking ? (
              <p className="rounded-lg border border-dashed p-2 text-sm italic text-gray-600" role="status" dir="auto">
                {t('assistant.looking_further')}
              </p>
            ) : !x.result.ok && x.result.code === 'passed_on' ? (
              <p className="text-sm" dir="auto">
                {t('assistant.errors.passed_on')}
              </p>
            ) : !x.result.ok ? (
              <p className="text-sm text-red-700" role="alert">
                {t(`assistant.errors.${x.result.code}`)}
              </p>
            ) : x.result.reply.lookup ? (
              <LookupAnswer lookup={x.result.reply.lookup} refs={x.refs ?? []} onLeave={onClose} />
            ) : x.result.reply.unknownReason === 'no_lookup' ? (
              <div className="space-y-2 text-sm">
                <p dir="auto">{t('assistant.studio.no_lookup')}</p>
                {suggestions}
                <p className="text-xs text-gray-600">{t('assistant.studio.no_lookup_noted')}</p>
              </div>
            ) : (
              <ReplyView
                reply={x.result.reply}
                onShowMe={onShowMe}
                onOpenPage={(path) => {
                  onClose();
                  navigate(path);
                }}
                onFillIn={fillIn}
                onLeave={onClose}
                onAsk={(q) => void ask(q)}
                busy={busy}
              />
            )}
          </div>
        ))}
        {filledIn && (
          <p className="rounded bg-blue-50 p-2 text-sm" role="status">
            {t('assistant.fill_in_done')}
          </p>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="space-y-2 border-t p-3">
        <label htmlFor="assistant-question" className="sr-only">
          {t('assistant.question_label')}
        </label>
        <textarea
          id="assistant-question"
          ref={inputRef}
          rows={2}
          dir="auto"
          maxLength={MAX_QUESTION_CHARS}
          className="w-full rounded border px-3 py-2 text-sm"
          placeholder={t('assistant.placeholder')}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-gray-600">
            {remaining !== null ? t('assistant.remaining', { count: remaining }) : ''}
          </span>
          <Button type="submit" size="sm" variant="primary" disabled={!question.trim() || busy || remaining === 0 || (studio.on && names.isLoading)} isLoading={busy}>
            {t('assistant.ask')}
          </Button>
        </div>
      </form>
    </section>
  );
}

function ReplyView({
  reply,
  onShowMe,
  onOpenPage,
  onFillIn,
  onLeave,
  onAsk,
  busy = false,
}: {
  reply: AssistantReply;
  onShowMe: (guideId: string) => void;
  onOpenPage: (path: string) => void;
  onFillIn: (prefill: AssistantPrefill) => void;
  onLeave: () => void;
  /** Asks a suggested question (reply.suggestions). */
  onAsk?: (question: string) => void;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const { prefill } = reply;
  // "Show me" whenever the answer comes from a guide, also for a question that only asks for
  // information: it opens the page and walks the steps, so the admin learns where things are
  // (owner, 24 Nov 2026). Nothing opens by itself.
  const showMe = reply.showMe ?? reply.guideIds[0] ?? null;
  // No guide covers it: "Show me" opens the page the answer is about (app map), when the admin presses it.
  const openPage = showMe ? null : reply.openPage ?? null;
  return (
    <div className="space-y-2 text-sm">
      <p className="whitespace-pre-line" dir="auto">{reply.answer}</p>
      {reply.unknownReason === 'missing_guide' && <p className="text-xs text-gray-600">{t('assistant.gap_noted')}</p>}
      {reply.source === 'code' && <p className="text-xs text-gray-600">{t('assistant.from_code')}</p>}
      {reply.guideIds.length > 0 && (
        <p className="text-xs">
          {t('assistant.sources')}{' '}
          {reply.guideIds.map((id, i) => (
            <span key={id}>
              {i > 0 && ', '}
              <Link to={`/admin/help#help-${id}`} className="underline" onClick={onLeave}>
                {t(`help.topics.${id}.title`)}
              </Link>
            </span>
          ))}
        </p>
      )}
      {(showMe || openPage || prefill) && (
        <div className="flex flex-wrap gap-2">
          {showMe && (
            <Button type="button" size="sm" variant="primary" onClick={() => onShowMe(showMe)}>
              {t('assistant.show_me')}
            </Button>
          )}
          {openPage && (
            <Button type="button" size="sm" variant="primary" onClick={() => onOpenPage(openPage)}>
              {t('assistant.show_me')}
            </Button>
          )}
          {prefill && (
            <Button type="button" size="sm" variant="outline" onClick={() => onFillIn(prefill)}>
              {t('assistant.fill_in')}
            </Button>
          )}
        </div>
      )}
      {onAsk && reply.suggestions && reply.suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {reply.suggestions.map((q) => (
            <button
              key={q}
              type="button"
              dir="auto"
              disabled={busy}
              className="rounded-full border bg-white px-3 py-1 text-start text-xs hover:bg-gray-50 disabled:opacity-50"
              onClick={() => onAsk(q)}
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
