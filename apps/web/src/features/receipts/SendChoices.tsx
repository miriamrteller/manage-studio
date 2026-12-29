import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { type ReceiptEmails } from './receiptEmails';

export type SendTo = 'me' | 'client' | 'both';
export const SEND_TO: Record<SendTo, ReceiptEmails> = {
  me: { client: false, me: true },
  client: { client: true, me: false },
  both: { client: true, me: true },
};

export interface SendLine {
  /** The address it goes to, or how many. */
  to?: ReactNode;
  /** "Sent on 29 Dec 2026, 14:05": the button then says "again". */
  sent?: string | null;
  /** Something to know about it that doesn't stop it. */
  note?: string | false | null;
  /** Why it can't be pressed; null or left out: it can. */
  cannot?: string | null;
  /** Several receipts at once: the button says how many. */
  count?: number;
}

/**
 * "Send to me", "Send to client" and "Send to both" (owner, 29 Dec 2026), each one press. Once sent,
 * a button says "again" and when it was sent stands beside it; "Send to both" never changes, as the
 * two dates above it already tell. Not made yet: the three are there, waiting, so it is clear what
 * comes next and that making sends nothing.
 */
export function SendChoices({
  me,
  client,
  both,
  busy = false,
  sending = null,
  onSend,
}: {
  me: SendLine;
  client: SendLine;
  both: Pick<SendLine, 'cannot'>;
  busy?: boolean;
  sending?: SendTo | null;
  onSend: (to: SendTo) => void;
}) {
  const { t } = useTranslation();
  const label = (to: 'me' | 'client', line: SendLine) =>
    line.count
      ? t(`finance.send_to.${to}_several`, { count: line.count })
      : t(line.sent ? `finance.send_to.${to}_again` : `finance.send_to.${to}`);
  const button = (to: SendTo, text: string, cannot?: string | null) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="min-w-[10.5rem] justify-center"
      disabled={busy || !!cannot}
      isLoading={sending === to}
      onClick={() => onSend(to)}
    >
      {text}
    </Button>
  );
  const row = (to: 'me' | 'client', line: SendLine) => (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1" data-testid={`send-to-${to}`}>
      {button(to, label(to, line), line.cannot)}
      <span className="min-w-[9rem] flex-1 text-xs text-gray-600">
        {line.sent && <span className="block font-medium text-gray-900">{line.sent}</span>}
        {line.note && <span className="block">{line.note}</span>}
        {line.cannot ? <span className="block">{line.cannot}</span> : line.to && <span className="block [overflow-wrap:anywhere]">{line.to}</span>}
      </span>
    </li>
  );
  return (
    <ul className="w-full space-y-2" aria-label={t('finance.send_to.title')} data-testid="send-choices" data-tour="receipt-send">
      {row('me', me)}
      {row('client', client)}
      <li data-testid="send-to-both">{button('both', t('finance.send_to.both'), both.cannot)}</li>
    </ul>
  );
}

/** The same three before there is a receipt to send. */
export function SendChoicesWaiting({ notToClient = false }: { /** "No receipts sent" is ticked for this client. */ notToClient?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1" data-testid="send-choices-waiting">
      <div className="grid max-w-md grid-cols-3 gap-2">
        {(['me', 'client', 'both'] as const).map((to) => (
          <Button key={to} type="button" variant="outline" size="sm" className="justify-center px-1 text-xs" disabled>
            {t(`finance.send_to.${to}`)}
          </Button>
        ))}
      </div>
      <p className="text-xs text-gray-600">{t(notToClient ? 'finance.send_to.waits_me' : 'finance.send_to.waits')}</p>
    </div>
  );
}
