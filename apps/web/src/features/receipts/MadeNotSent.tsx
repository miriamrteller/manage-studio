import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { receiptBox } from '@shared/paymentReceipt';
import { Button } from '@/components/ui/button';
import { useOnePress } from '@/hooks/useOnePress';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { PersonName } from '@/features/people/components/PersonName';
import { PaymentReceiptBox } from './PaymentReceiptBox';
import { ReceiptEmailBoxes } from './ReceiptEmailBoxes';
import { sendStartsWith, type ReceiptEmails } from './receiptEmails';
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
 * separate"). Each has its own Open receipt and Send receipt (the receipt box); one button sends
 * all that can be sent, to whoever is ticked
 * beside it ("Email to client", "Email to me"). Nothing here is sent without a press.
 */
export function MadeNotSent({ items, onChanged }: { items: MadeReceipt[]; onChanged?: () => void }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [shown, setShown] = useState(PAGE);
  const [picked, setTo] = useState<ReceiptEmails | null>(null);
  const visible = items.slice(0, shown);

  // The same records the receipt boxes below read, so the button and the rows always agree.
  const loaded = useQueries({
    queries: visible.map((item) => ({
      queryKey: queryKeys.paymentReceipt(tenant?.id, item.paymentId),
      queryFn: () => PaymentReceiptService.load(tenant!.id, item.paymentId),
      enabled: !!tenant?.id,
    })),
  });
  // With imported payments among them, no client is ticked until the studio ticks it.
  const to = picked ?? sendStartsWith(loaded.map((l) => l.data));
  const canSend = visible.filter((_, i) => {
    const p = loaded[i]?.data;
    if (!p) return false;
    // Only "Email to me": the client's email doesn't matter.
    if (to.client && (!p.person?.email?.trim() || p.person.no_receipts_or_sign_in)) return false;
    const box = receiptBox(p, { invoicingProvider: tenant?.invoicing_provider, clientEmail: p.person?.email });
    return box.state === 'made' && !box.sentAt;
  });

  const sendAll = useMutation({
    mutationFn: async (list: MadeReceipt[]) => {
      const failed: Array<{ name: string; why: string }> = [];
      let sent = 0;
      // One at a time: a refusal stops only its own receipt.
      for (const item of list) {
        try {
          await PaymentReceiptService.sendEmail(item.paymentId, to);
          sent += 1;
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

  const press = useOnePress((list: MadeReceipt[]) => sendAll.mutateAsync(list));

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
          {(canSend.length > 1 || sendAll.isPending) && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded border bg-gray-50 p-3">
              <ReceiptEmailBoxes value={to} onChange={setTo} disabled={sendAll.isPending} />
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="ms-auto"
                isLoading={sendAll.isPending}
                disabled={sendAll.isPending || canSend.length === 0 || (!to.client && !to.me)}
                onClick={() => void press(canSend)}
              >
                {t('finance.made_not_sent.send', { count: canSend.length })}
              </Button>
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
