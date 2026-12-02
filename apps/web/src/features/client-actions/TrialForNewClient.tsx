import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import type { AddedClient } from './AddClientDialog';
import { SendTrialDialog } from './SendTrialDialog';
import { TrialService, type TrialStatuses } from './trialService';

/**
 * The free trial for someone just added on Students (owner, 2 Dec 2026): trials belong to a lead,
 * so this finds the family's lead by email (one lead per email) or makes one, then opens Send
 * trial link for it.
 */
async function leadFor(tenantId: string, added: AddedClient): Promise<string> {
  const email = (added.email ?? '').trim().toLowerCase();
  const { data: found } = await supabase
    .from('leads')
    .select('id, child_name, child_birth_date, stage')
    .eq('tenant_id', tenantId)
    .ilike('email', email.replace(/[\\%_]/g, (c) => `\\${c}`))
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (found) {
    const lead = found as { id: string; child_name: string | null; child_birth_date: string | null; stage: string };
    const patch: Record<string, unknown> = {};
    // Never wipe what the lead already says: fill only what is missing.
    if (!lead.child_name && added.childName) patch.child_name = added.childName;
    if (!lead.child_birth_date && added.childBirthDate) patch.child_birth_date = added.childBirthDate;
    if (lead.stage === 'new') patch.stage = 'contacted';
    if (Object.keys(patch).length > 0) await supabase.from('leads').update(patch).eq('id', lead.id);
    return lead.id;
  }
  const { data, error } = await supabase
    .from('leads')
    .insert({
      tenant_id: tenantId,
      name: added.parentName.trim() || added.childName.trim(),
      email,
      phone: added.phone?.trim() || null,
      child_name: added.childName.trim() || null,
      child_birth_date: added.childBirthDate || null,
      stage: 'contacted',
      channel: 'direct',
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(error?.message ?? 'Could not save the lead');
  return (data as { id: string }).id;
}

export function TrialForNewClient({ added, onClose }: { added: AddedClient; onClose: () => void }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const [state, setState] = useState<{ leadId: string; statuses: TrialStatuses } | 'loading' | 'error'>('loading');

  useEffect(() => {
    let live = true;
    if (!tenant?.id || !added.email) {
      setState('error');
      return;
    }
    (async () => {
      const leadId = await leadFor(tenant.id, added);
      const statuses = await TrialService.statuses([leadId]);
      if (live) setState({ leadId, statuses });
    })().catch(() => live && setState('error'));
    return () => {
      live = false;
    };
  }, [tenant?.id, added]);

  if (state === 'loading' || state === 'error') {
    return (
      <Modal isOpen title={t('client_actions.trial.title')} onClose={onClose} size="sm">
        <p role={state === 'error' ? 'alert' : 'status'} className="text-sm">
          {state === 'error' ? t('client_actions.trial.result_failed') : t('common.loading')}
        </p>
        <div className="mt-4 flex justify-end">
          <Button variant="outline" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      </Modal>
    );
  }
  return (
    <SendTrialDialog
      recipients={[{ id: state.leadId, name: added.childName || added.parentName, email: added.email }]}
      classes={state.statuses.classes}
      summaries={state.statuses.leads}
      onClose={onClose}
    />
  );
}
