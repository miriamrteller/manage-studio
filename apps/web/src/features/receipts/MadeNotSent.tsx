import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { receiptBox } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { useOnePress } from '@/hooks/useOnePress';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { PersonName } from '@/features/people/components/PersonName';
import { PaymentReceiptBox } from './PaymentReceiptBox';
import { useDontSendSaving } from './DontSendTick';
import { SEND_TO, SendChoices, type SendTo } from './SendChoices';
import { markedNotToSend } from './receiptEmails';
import { PaymentReceiptService, ReceiptActionError } from './paymentReceiptService';

export interface MadeReceipt {
  paymentId: string;
  /** The client, whose page the name opens. */
  personId?: string | null;
  name: string;
  /** Date and amount, as the list shows them. */
  facts: string;
}

/** How many show before "Show more". */
const PAGE = 20;

/**
 * Receipts that were made and not sent yet (owner, 29 Dec 2026: "the create and send must be
 * separate"). Each has its own Open receipt and send buttons (the receipt box); the same three
 * buttons above send all that can be sent, and say how many. Nothing here is sent without a press.
 */
export function MadeNotSent({ items, onChanged }: { items: MadeReceipt[]; onChanged?: () => void }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [shown, setShown] = useState(PAGE);
  const visible = items.slice(0, shown);

  // The same records the receipt boxes below read, so the button and the rows always agree.
  const loaded = useQueries({
    queries: visible.map((item) => ({
      queryKey: queryKeys.paymentReceipt(tenant?.id, item.paymentId),
      queryFn: () => PaymentReceiptService.load(tenant!.id, item.paymentId),
      enabled: !!tenant?.id,
    })),
  });
  const made = visible.flatMap((item, i) => {
    const p = loaded[i]?.data;
    if (!p) return [];
    const box = receiptBox(p, { invoicingProvider: tenant?.invoicing_provider, clientEmail: p.person?.email });
    if (box.state !== 'made') return [];
    const marked = markedNotToSend(p);
    return [{
      item,
      marked,
      // Each goes once from here; one receipt's own buttons send it again.
      client: !box.sentAt && !marked && !!p.person?.email?.trim() && !p.person.no_receipts_or_sign_in,
      me: !p.studio_sent_at,
      meUnknown: p.studio_sent_unknown === true,
    }];
  });
  const goes = (to: SendTo) => made.filter((m) => (SEND_TO[to].client && m.client) || (SEND_TO[to].me && m.me));
  const markedCount = made.filter((m) => m.marked).length;
  const marking = useDontSendSaving();

  const sendAll = useMutation({
    mutationFn: async (to: SendTo) => {
      const failed: Array<{ name: string; why: string }> = [];
      let sent = 0;
      // One at a time: a refusal stops only its own receipt.
      for (const { item, client, me } of goes(to)) {
        try {
          const r = await PaymentReceiptService.sendEmail(item.paymentId, { client: SEND_TO[to].client && client, me: SEND_TO[to].me && me });
          sent += 1;
          // The client has it, the studio's own copy didn't go.
          if (r?.copy_failed) failed.push({ name: item.name, why: t('finance.receipt_emails.copy_failed') });
        } catch (err) {
          const reason = err instanceof ReceiptActionError ? err.reason : 'failed';
          failed.push({ name: item.name, why: t(`finance.receipt_box.refusal.${reason}`) });
        }
      }
      return { sent, failed };
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt() });
      onChanged?.();
    },
  });

  const press = useOnePress((to: SendTo) => sendAll.mutateAsync(to));

  if (items.length === 0 && !sendAll.data) return null;

  return (
    <section className="space-y-2 pt-2" aria-labelledby="made-not-sent" data-testid="made-not-sent">
      {items.length > 0 && (
        <>
          <div>
            <h3 id="made-not-sent" className="font-semibold">
              {t('finance.made_not_sent.title', { count: items.length })}
            </h3>
            <p className="text-sm text-gray-600">{t('finance.made_not_sent.what')}</p>
          </div>
          {(made.length > 1 || sendAll.isPending) && (
            <div className="space-y-2 rounded border bg-gray-50 p-3 text-sm" data-testid="send-several">
              <SendChoices
                me={{ count: goes('me').length, cannot: goes('me').length > 0 ? null : t('finance.send_to.me_has_all'), note: made.some((m) => m.meUnknown) && t('finance.send_to.me_unknown') }}
                client={{
                  count: goes('client').length,
                  cannot: goes('client').length > 0 ? null : t(markedCount === made.length ? 'finance.send_to.marked' : 'finance.send_to.client_none'),
                }}
                both={{ cannot: goes('client').length > 0 ? null : t('finance.send_to.client_none') }}
                busy={sendAll.isPending || marking}
                sending={sendAll.isPending ? sendAll.variables : null}
                onSend={(to) => void press(to)}
              />
              {markedCount > 0 && goes('client').length > 0 && (
                <p className="text-xs text-gray-600">{t('finance.dont_send.left_out', { count: markedCount })}</p>
              )}
            </div>
          )}
        </>
      )}
      {sendAll.data && !sendAll.isPending && (
        <div className="text-sm" role="status">
          {sendAll.data.sent > 0 && <p>{t('finance.made_not_sent.sent', { count: sendAll.data.sent })}</p>}
          {sendAll.data.failed.map((f, i) => (
            <p key={i} className="text-destructive">
              <bdi>{f.name}</bdi>: {f.why}
            </p>
          ))}
        </div>
      )}
      <ul className="space-y-2 text-sm">
        {visible.map((item) => (
          <li key={item.paymentId} className="flex flex-wrap items-center gap-3 rounded border p-3">
            <div className="min-w-[10rem] flex-1">
              <p className="font-medium" dir="auto">
                <PersonName personId={item.personId}>{item.name}</PersonName>
              </p>
              <p className="text-gray-600" dir="auto">
                {item.facts}
              </p>
            </div>
            <PaymentReceiptBox paymentId={item.paymentId} onChanged={onChanged} />
          </li>
        ))}
      </ul>
      {items.length > shown && (
        <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>
          {t('finance.todo.show_more', { count: items.length - shown })}
        </Button>
      )}
    </section>
  );
}
