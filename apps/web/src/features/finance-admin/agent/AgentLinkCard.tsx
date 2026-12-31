import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE, studioDate } from '@shared/studioTime';
import {
  AGENT_DAILY_READS,
  AGENT_LINK_NAME_MAX,
  AGENT_LINK_RELEASE,
  agentLinkUrl,
} from '@shared/agentLink';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { AgentLinkService, type AgentLink } from './agentLinkService';

/** True when this studio has "Use your own AI assistant" (release list). */
export function useAgentLinkOn(): boolean {
  return useIsReleased()(AGENT_LINK_RELEASE);
}

const ASSISTANTS = ['claude', 'chatgpt', 'grok'] as const;
type Assistant = (typeof ASSISTANTS)[number];

/** Copy text; false when the clipboard is not available (the link stays selectable). */
async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

/**
 * "Use your own AI assistant" (owner yes, 28 Dec 2026): a private, read-only link to the
 * studio's Finance for ChatGPT, Claude or Grok. One question (a name), everything else filled
 * in. The link is shown once. Every link is listed with when it was last used, and can be
 * switched off. Rules: packages/shared/src/agentLink.ts.
 */
export function AgentLinkCard() {
  const { t, i18n } = useTranslation();
  const k = (key: string, opts?: Record<string, unknown>) => t(`finance.agent_link.${key}`, opts ?? {});
  const tenant = useTenant();
  const ids = useId();
  const queryClient = useQueryClient();

  const [making, setMaking] = useState(false);
  const [name, setName] = useState(() => k('name_default'));
  const [showNames, setShowNames] = useState(false);
  const [madeKey, setMadeKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [assistant, setAssistant] = useState<Assistant>('claude');

  const links = useQuery({
    queryKey: queryKeys.agentLinks(tenant?.id),
    queryFn: () => AgentLinkService.list(),
    enabled: !!tenant?.id,
  });

  const create = useMutation({
    mutationFn: () => AgentLinkService.create(name.trim(), showNames),
    onSuccess: (made) => {
      setMadeKey(made.key);
      setMaking(false);
      setCopied(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.agentLinks(tenant?.id) });
    },
  });

  const switchOff = useMutation({
    mutationFn: (id: string) => AgentLinkService.switchOff(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.agentLinks(tenant?.id) }),
  });

  const locale = localeFor(i18n.language);
  const today = studioDate();
  const usedLine = (link: AgentLink) => {
    if (!link.last_used_at) return k('never_used');
    const when = formatDate(link.last_used_at, locale, { hour: '2-digit', minute: '2-digit', timeZone: STUDIO_TIME_ZONE });
    const reads = link.reads_day === today ? link.reads_count : 0;
    return k('last_used', { when, count: reads });
  };

  const url = madeKey ? agentLinkUrl(madeKey) : '';
  const steps = madeKey
    ? assistant === 'grok'
      ? [k('steps.grok_1'), k('steps.grok_2', { command: `grok mcp add --transport http opalswift ${url}` })]
      : [k(`steps.${assistant}_1`), k(`steps.${assistant}_2`), k(`steps.${assistant}_3`)]
    : [];
  const nameOk = name.trim().length > 0 && name.trim().length <= AGENT_LINK_NAME_MAX;
  const list = links.data ?? [];

  return (
    <section className="card border border-gray-200 p-4 space-y-3" aria-labelledby={`${ids}-title`}>
      <h3 id={`${ids}-title`} className="text-lg font-semibold">
        {k('title')}
      </h3>
      <p className="text-sm text-gray-600">{k('intro')}</p>
      {/* [[LAWYER: confirm]] (lawyer list L7): Finance figures go to the AI company the studio picks. */}
      <p className="text-sm text-gray-600">{k('where_it_goes')}</p>

      {!making && !madeKey && (
        <Button
          variant="primary"
          onClick={() => {
            setMaking(true);
            create.reset();
          }}
        >
          {k('make')}
        </Button>
      )}

      {making && (
        <form
          className="space-y-3 rounded border border-gray-200 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (nameOk) create.mutate();
          }}
        >
          <label className="block text-sm" htmlFor={`${ids}-name`}>
            <span className="mb-1 block font-medium">{k('name')}</span>
            <input
              id={`${ids}-name`}
              className="w-full rounded border px-3 py-2"
              value={name}
              maxLength={AGENT_LINK_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="flex items-start justify-between gap-3">
            <div>
              <label htmlFor={`${ids}-names`} className="block text-sm font-medium">
                {k('show_names')}
              </label>
              <p className="text-sm text-gray-600">{k(showNames ? 'show_names_on' : 'show_names_off')}</p>
            </div>
            <Switch id={`${ids}-names`} checked={showNames} onCheckedChange={setShowNames} />
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-primary">{k('filled_in')}</summary>
            <ul className="mt-2 list-disc space-y-1 ps-5 text-gray-700">
              <li>{k('filled.read_only')}</li>
              <li>{k('filled.what')}</li>
              <li>{k('filled.reads', { count: AGENT_DAILY_READS })}</li>
              <li>{k('filled.until_off')}</li>
            </ul>
          </details>
          {create.isError && (
            <p className="alert-error" role="alert">
              {String(create.error?.message).includes('too many') ? k('too_many') : k('failed')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={!nameOk} isLoading={create.isPending}>
              {k('create')}
            </Button>
            <Button type="button" variant="outline" onClick={() => setMaking(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}

      {madeKey && (
        <div className="space-y-3 rounded border border-gray-200 p-3">
          <p className="font-medium">{k('ready')}</p>
          <p className="text-sm text-gray-600">{k('shown_once')}</p>
          <p dir="ltr" className="break-all rounded bg-gray-100 px-3 py-2 text-start font-mono text-sm" aria-label={k('link_label')}>
            {url}
          </p>
          <Button
            variant="primary"
            onClick={async () => {
              if (await copyText(url)) setCopied(true);
            }}
          >
            {copied ? k('copied') : k('copy')}
          </Button>
          <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm">{k('like_a_password')}</p>
          <div>
            <p className="text-sm font-medium">{k('how_to_add')}</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={k('how_to_add')}>
              {ASSISTANTS.map((a) => (
                <Button
                  key={a}
                  size="sm"
                  variant={assistant === a ? 'primary' : 'outline'}
                  aria-pressed={assistant === a}
                  onClick={() => setAssistant(a)}
                >
                  {k(`assistants.${a}`)}
                </Button>
              ))}
            </div>
            <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm">
              {steps.map((s) => (
                <li key={s} className="break-words">
                  {s}
                </li>
              ))}
            </ol>
          </div>
          <Button variant="outline" onClick={() => setMadeKey(null)}>
            {k('done')}
          </Button>
        </div>
      )}

      {list.length > 0 && (
        <div>
          <p className="text-sm font-medium">{k('your_links')}</p>
          <ul className="mt-1 divide-y divide-gray-100">
            {list.map((link) => {
              const on = !link.switched_off_at;
              return (
                <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <p className="text-sm">
                      {link.name}{' '}
                      <span className={`rounded-full px-2 py-0.5 text-xs ${on ? 'bg-green-50 text-green-800' : 'bg-gray-100 text-gray-700'}`}>
                        {on ? k('on') : k('off')}
                      </span>
                    </p>
                    <p className="text-sm text-gray-600">
                      {usedLine(link)}
                      {link.show_names ? ` · ${k('names_shown')}` : ''}
                    </p>
                  </div>
                  {on && (
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={switchOff.isPending && switchOff.variables === link.id}
                      onClick={() => switchOff.mutate(link.id)}
                    >
                      {k('switch_off')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {switchOff.isError && (
            <p className="alert-error" role="alert">
              {k('failed')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
