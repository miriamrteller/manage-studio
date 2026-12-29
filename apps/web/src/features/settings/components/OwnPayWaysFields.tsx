import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  cleanDetails,
  newOwnWayId,
  OWN_WAY_NAME_MAX,
  OWN_WAYS_MAX,
  ownWayMethod,
  ownWayNameText,
  PAY_DETAILS_MAX,
  type OwnPayWay,
  type PayDirectWay,
} from '@shared/paymentMethods';

/** One own way as the studio is typing it: the name may still be empty. */
export interface OwnWayDraft {
  id: string;
  name: string;
  details: string;
  proof: boolean;
}

/** Pure: the ways to save. A way with no name yet is left out (nothing to show clients). */
export function ownWaysToSave(drafts: readonly OwnWayDraft[]): OwnPayWay[] {
  return drafts.flatMap((d) => {
    const name = ownWayNameText(d.name);
    return name ? [{ id: d.id, name, details: cleanDetails(d.details), proof: d.proof }] : [];
  });
}

/** Pure: the ways as the client would see them now ("What your client sees"). */
export function ownWaysForPreview(drafts: readonly OwnWayDraft[]): PayDirectWay[] {
  return ownWaysToSave(drafts).map((w) => ({ method: ownWayMethod(w.id), details: w.details, name: w.name, proof: w.proof }));
}

/**
 * "Your own ways" on Settings › Online payments (owner, 29 Dec 2026: "add other in payment
 * options, eg zell, custom"): each way has a name the studio chooses, what clients need to pay
 * it, and a tick to ask for a payment screenshot. "+ Add another way" up to OWN_WAYS_MAX.
 * Saved with the page's Save button.
 */
export function OwnPayWaysFields({ ways, onChange }: { ways: OwnWayDraft[]; onChange: (ways: OwnWayDraft[]) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const P = 'settings.photo_shop';
  const update = (wayId: string, patch: Partial<OwnWayDraft>) =>
    onChange(ways.map((w) => (w.id === wayId ? { ...w, ...patch } : w)));
  const add = () => {
    const wayId = newOwnWayId(ways);
    onChange([...ways, { id: wayId, name: '', details: '', proof: true }]);
    window.setTimeout(() => document.getElementById(`${id}-${wayId}-name`)?.focus(), 0);
  };

  return (
    <div className="space-y-3">
      {ways.map((w, i) => (
        <fieldset key={w.id} className="space-y-1 rounded-md border border-dashed border-primary/40 bg-white p-3">
          <legend className="sr-only">{t(`${P}.own_way_n`, { n: i + 1 })}</legend>
          <label htmlFor={`${id}-${w.id}-name`} className="block text-sm font-medium">{t(`${P}.own_way_name`)}</label>
          <Input id={`${id}-${w.id}-name`} dir="auto" autoComplete="off" className="max-w-xs" maxLength={OWN_WAY_NAME_MAX}
            placeholder={t(`${P}.own_way_name_placeholder`)} aria-describedby={`${id}-${w.id}-note`}
            value={w.name} onChange={(e) => update(w.id, { name: e.target.value })} />
          <p id={`${id}-${w.id}-note`} className="text-xs text-muted-foreground">
            {w.name.trim() ? '' : t(`${P}.own_way_name_missing`)}
          </p>
          <label htmlFor={`${id}-${w.id}-details`} className="block text-sm font-medium">{t(`${P}.own_way_details`)}</label>
          <Textarea id={`${id}-${w.id}-details`} dir="auto" rows={3} maxLength={PAY_DETAILS_MAX}
            placeholder={t(`${P}.own_way_details_placeholder`)}
            value={w.details} onChange={(e) => update(w.id, { details: e.target.value })} />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={w.proof}
                onChange={(e) => update(w.id, { proof: e.target.checked })} />
              {t(`${P}.own_way_proof`)}
            </label>
            <Button variant="ghost" size="sm" className="text-error"
              onClick={() => onChange(ways.filter((x) => x.id !== w.id))}>
              {t(`${P}.own_way_remove`)}
            </Button>
          </div>
        </fieldset>
      ))}
      {ways.length < OWN_WAYS_MAX ? (
        <Button variant="outline" size="sm" onClick={add}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t(`${P}.own_way_add`)}
        </Button>
      ) : (
        <p className="text-xs text-muted-foreground">{t(`${P}.own_ways_full`, { n: OWN_WAYS_MAX })}</p>
      )}
    </div>
  );
}
