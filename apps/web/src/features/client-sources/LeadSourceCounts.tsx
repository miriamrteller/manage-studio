import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { cameFromKey, leadCameFrom, type CameFrom } from '@shared/clientSources';

interface CountedLead {
  channel: string;
  source_id?: string | null;
  created_at: string;
}

/** Leads per "came from" choice, most first. */
export function countLeadsBySource(
  leads: readonly CountedLead[],
  year: number,
): Array<{ key: string; cameFrom: CameFrom; count: number }> {
  const counts = new Map<string, { cameFrom: CameFrom; count: number }>();
  for (const lead of leads) {
    if (new Date(lead.created_at).getFullYear() !== year) continue;
    const cameFrom = leadCameFrom(lead);
    const key = cameFromKey(cameFrom);
    if (!key) continue;
    const entry = counts.get(key) ?? { cameFrom, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.count - a.count);
}

interface Props {
  leads: readonly CountedLead[];
  labelOf: (cameFrom: CameFrom) => string | null;
  activeKey: string;
  onPick: (key: string) => void;
  now?: Date;
}

/** Leads page: "Where your leads come from (this year)". Tap a line to see those leads. */
export function LeadSourceCounts({ leads, labelOf, activeKey, onPick, now = new Date() }: Props) {
  const { t } = useTranslation();
  const rows = useMemo(() => countLeadsBySource(leads, now.getFullYear()), [leads, now]);
  if (rows.length === 0) return null;
  const max = rows[0].count;
  return (
    <section className="card space-y-2 p-4" aria-labelledby="lead-source-counts-title">
      <h2 id="lead-source-counts-title" className="font-semibold">
        {t('client_sources.counts_title')}
      </h2>
      <ul className="space-y-1">
        {rows.map((r) => {
          const label = labelOf(r.cameFrom) ?? '';
          const active = activeKey === r.key;
          return (
            <li key={r.key}>
              <button
                type="button"
                className={`flex w-full items-center gap-3 rounded px-1 py-1 text-sm text-start hover:bg-gray-50 ${active ? 'font-semibold' : ''}`}
                aria-pressed={active}
                aria-label={t('client_sources.counts_line', { source: label, count: r.count })}
                onClick={() => onPick(active ? '' : r.key)}
              >
                <span className="w-32 shrink-0 truncate">{label}</span>
                <span className="h-3 grow rounded bg-gray-100" aria-hidden="true">
                  <span
                    className="block h-3 rounded"
                    style={{ width: `${(r.count / max) * 100}%`, backgroundColor: 'var(--color-primary, #6d5bd0)' }}
                  />
                </span>
                <span className="w-8 text-end tabular-nums">{r.count}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{t('client_sources.counts_hint')}</p>
    </section>
  );
}
