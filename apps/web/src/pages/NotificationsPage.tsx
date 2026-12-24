import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { NotificationLog } from '@/components/shared/NotificationLog';
import { NotificationBlastForm } from '@/features/notifications-admin/components/NotificationBlastForm';
import { AutomaticEmailGroups } from '@/features/notifications-admin/components/AutomaticEmailGroups';
import { OwnAutoEmails } from '@/features/auto-emails/OwnAutoEmails';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { useSearchParams } from 'react-router-dom';

import { queryKeys } from '@/lib/queryKeys';
export default function NotificationsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  // ?tab=reminders opens Automatic emails straight away (the link from Quotes).
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'compose' | 'history' | 'reminders'>(
    params.get('tab') === 'reminders' ? 'reminders' : 'compose',
  );
  // The studio's own automatic emails (owner, 22 Dec 2026): a box at the top, the set emails below it,
  // in groups that follow how the studio works (owner, 24 Dec 2026).
  const isReleased = useIsReleased();
  const ownEmails = isReleased('own_auto_emails');

  const handleBlastSent = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.notificationLog() });
    setTab('history');
  };

  return (
    <div className="space-y-4 p-4">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold">{t('pages.notifications.title')}</h1>
        <p className="text-gray-600">{t('pages.notifications.description')}</p>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as 'compose' | 'history' | 'reminders')}>
        <TabsList>
          <TabsTrigger value="compose">{t('pages.notifications.tab_compose')}</TabsTrigger>
          <TabsTrigger value="history">{t('pages.notifications.tab_history')}</TabsTrigger>
          <TabsTrigger value="reminders">{t('pages.notifications.tab_reminders')}</TabsTrigger>
        </TabsList>
        <TabsContent value="compose" className="pt-4">
          <NotificationBlastForm onSentSuccess={handleBlastSent} />
        </TabsContent>
        <TabsContent value="history" className="pt-4">
          <NotificationLog />
        </TabsContent>
        <TabsContent value="reminders" className="space-y-4 pt-4">
          {ownEmails && <OwnAutoEmails />}
          <AutomaticEmailGroups />
        </TabsContent>
      </Tabs>
    </div>
  );
}
