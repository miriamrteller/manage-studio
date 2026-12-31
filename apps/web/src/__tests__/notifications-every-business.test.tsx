// @vitest-environment jsdom
/**
 * Bug (owner, 24 Dec 2026): "this is not a class based business" and "the whole notification
 * section has cross business references". Notifications (Compose, History, Automatic emails)
 * must show each studio only what fits how it works: Classes, Appointments, Projects, or a mix.
 * Rule: packages/shared/src/notifications.ts. This test draws the screens for every mix, in
 * English and Hebrew, and fails on a word from a way of working the studio doesn't use.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import {
  AUTOMATIC_EMAILS,
  LOGGED_EMAIL_NAME_KEYS,
  automaticEmailGroupsFor,
  blastAudiencesFor,
  defaultFeatureKeys,
  loggedEmailNameKey,
  workModesKey,
  type FeatureKey,
  type NotificationModes,
} from '@shared/index';
import { NotificationBlastForm } from '@/features/notifications-admin/components/NotificationBlastForm';
import { AutomaticEmailGroups } from '@/features/notifications-admin/components/AutomaticEmailGroups';
import { NotificationLogTable } from '@/components/shared/NotificationLogTable';
import { serverBlastScope } from '@/features/notifications-admin/services/notificationBlastService';
import i18n from '@/i18n/i18n';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

const features = { keys: new Set<string>() };
const enrolments = { open: false };

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('@/hooks/useHasFeature', () => ({
  useHasFeature: () => ({
    hasFeature: (key: string) => features.keys.has(key),
    hasAnyFeature: (keys: string[]) => keys.some((k) => features.keys.has(k)),
    isLoading: false,
  }),
}));
vi.mock('@/hooks/useHasClassEnrolments', () => ({
  useHasClassEnrolments: (enabled: boolean) => enabled && enrolments.open,
}));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => true }));
vi.mock('@/features/classes/hooks/useClasses', () => ({ useClasses: () => ({ classes: [], isLoading: false }) }));
vi.mock('@/features/levels/hooks/useLevels', () => ({ useLevels: () => ({ levels: [], isLoading: false }) }));
vi.mock('@/features/auto-emails/autoEmailService', () => ({
  useOfferingChoices: () => ({ data: [], isLoading: false }),
  choosableOfferings: <T,>(all: readonly T[]) => [...all],
}));
vi.mock('@/features/notifications-admin/hooks/useNotificationBlast', () => ({
  useNotificationBlast: () => ({ previewRecipients: vi.fn(), isPreviewing: false, sendBlast: vi.fn(), isSending: false }),
}));
vi.mock('@/features/quotes/hooks/useQuotes', () => ({
  useAutomaticEmails: () => ({
    settings: new Proxy({}, { get: () => true }),
    isLoading: false,
    error: null,
    toggle: { isPending: false, mutate: vi.fn() },
  }),
  useMonthlyReminderDays: () => ({ days: [5, 15], isLoading: false, error: null, save: { isPending: false, isSuccess: false, isError: false, mutate: vi.fn() } }),
  useReviewUrl: () => ({ reviewUrl: null, isLoading: true, save: { mutate: vi.fn() } }),
}));
// Their own words and the class reminders box are tested elsewhere; here only who sees them.
vi.mock('@/features/email-texts/AutomaticEmailWords', () => ({ AutomaticEmailWords: () => null }));
vi.mock('@/features/notifications-admin/components/ClassRemindersSetting', async () => {
  const { useTranslation } = await import('react-i18next');
  return {
    ClassRemindersSetting: () => {
      const { t } = useTranslation();
      return <p>{t('pages.notifications.reminders.title')}</p>;
    },
  };
});

const MIXES: NotificationModes[] = [
  { classes: true, appointments: false, projects: false },
  { classes: false, appointments: true, projects: false },
  { classes: false, appointments: false, projects: true },
  { classes: true, appointments: true, projects: false },
  { classes: false, appointments: true, projects: true },
  { classes: true, appointments: true, projects: true },
];

/** Words that belong to one way of working, in each language. */
const FOREIGN: Record<'classes' | 'appointments' | 'projects', Record<'en' | 'he', RegExp>> = {
  classes: { en: /\b(class|classes|level|levels|enrol\w*|pupils?|families)\b/i, he: /שיעור|לפי רמה|הרשמה|נרשמ|חוג|משפחות/ },
  appointments: { en: /\bappointments?\b/i, he: /(^|[\s"(])תור(ים)?([\s.,)"]|$)/ },
  projects: { en: /\b(projects?|quotes?|gallery)\b/i, he: /פרויקט|הצעת מחיר|גלריה/ },
};

function studio(m: NotificationModes) {
  const profile = {
    paymentFlow: m.projects ? (m.classes || m.appointments ? 'both' : 'project') : 'recurring',
    teachesClasses: m.classes,
    familyAccounts: m.classes,
    clientBooking: m.appointments,
  } as const;
  features.keys = new Set(defaultFeatureKeys(profile));
  // Projects without Appointments would still turn recurring billing on through 'both'; that's fine.
  setTenant('generic', { profile });
}

function expectNoForeignWords(m: NotificationModes, lang: 'en' | 'he', label: string) {
  const text = document.body.textContent ?? '';
  for (const mode of ['classes', 'appointments', 'projects'] as const) {
    if (m[mode]) continue;
    const hit = text.match(FOREIGN[mode][lang]);
    expect(hit?.[0], `${label} ${workModesKey(m)} ${lang}: "${hit?.[0]}" is ${mode} wording`).toBeUndefined();
  }
}

beforeEach(async () => {
  enrolments.open = false;
  await setLanguage('en');
});

describe('Notifications show each studio only what fits how it works', () => {
  for (const m of MIXES) {
    for (const lang of ['en', 'he'] as const) {
      it(`Compose: ${workModesKey(m)} (${lang})`, async () => {
        studio(m);
        await setLanguage(lang);
        const { unmount } = renderInApp(<NotificationBlastForm />);
        expectNoForeignWords(m, lang, 'Compose');
        unmount();
      });

      it(`Automatic emails: ${workModesKey(m)} (${lang})`, async () => {
        studio(m);
        await setLanguage(lang);
        const { unmount } = renderInApp(<AutomaticEmailGroups />);
        expectNoForeignWords(m, lang, 'Automatic emails');
        unmount();
      });
    }
  }

  it('Compose keeps levels and classes for a Classes studio, and offers one package for the others', () => {
    studio({ classes: true, appointments: false, projects: false });
    renderInApp(<NotificationBlastForm />);
    expect(screen.getByRole('radio', { name: 'By level' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'By class' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'By package or service' })).toBeNull();
  });

  it('Compose for an appointments studio: All clients, By package or service, Leads', () => {
    studio({ classes: false, appointments: true, projects: false });
    renderInApp(<NotificationBlastForm />);
    expect(screen.getByRole('radio', { name: 'By package or service' })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'By class' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'Leads (not booked yet)' })).toBeInTheDocument();
  });

  it('Automatic emails: the class reminders only with Classes', () => {
    studio({ classes: false, appointments: true, projects: true });
    renderInApp(<AutomaticEmailGroups />);
    expect(screen.queryByText('Class reminders')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Appointments' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument();
  });
});

describe('no place where something can be done today disappears (owner, 24 Dec 2026)', () => {
  it('a studio that unticked Classes but still has class enrolments keeps every class setting', () => {
    enrolments.open = true;
    studio({ classes: false, appointments: true, projects: false });
    renderInApp(<AutomaticEmailGroups />);
    expect(screen.getByRole('heading', { name: 'Classes' })).toBeInTheDocument();
    expect(screen.getByText('Class reminders')).toBeInTheDocument();
    expect(screen.getByText('Unpaid class place reminders')).toBeInTheDocument();
    expect(screen.getByText('Enrolment confirmation')).toBeInTheDocument();
  });

  it('the rule keeps the Classes group for open class enrolments', () => {
    const has = () => true;
    const without = automaticEmailGroupsFor({ classes: false, appointments: false, projects: false, has });
    const withEnrolments = automaticEmailGroupsFor({ classes: false, appointments: false, projects: false, has, hasClassEnrolments: true });
    expect(without.map((g) => g.group)).not.toContain('classes');
    expect(withEnrolments.find((g) => g.group === 'classes')?.keys).toEqual([
      'class_emails',
      'enrolment_confirmation',
      'unpaid_reminder',
      'monthly_reminder',
      'most_paid_line',
    ]);
  });
});

describe('the shared rule', () => {
  it('audiences follow the ticks', () => {
    expect(blastAudiencesFor({ classes: true, appointments: false, projects: false })).toEqual(['all', 'level', 'class', 'leads']);
    expect(blastAudiencesFor({ classes: false, appointments: true, projects: false })).toEqual(['all', 'offering', 'leads']);
    expect(blastAudiencesFor({ classes: false, appointments: false, projects: false })).toEqual(['all', 'leads']);
    expect(blastAudiencesFor({ classes: false, appointments: true, projects: false }, { byOffering: false })).toEqual(['all', 'leads']);
  });

  it('one package goes to the server as its class scope (which takes any offering)', () => {
    expect(serverBlastScope('offering')).toBe('class');
    expect(serverBlastScope('leads')).toBe('leads');
  });

  it('a group shows only with its way of working, and an email only with the feature it needs', () => {
    const has = (keys: FeatureKey[]) => (k: FeatureKey) => keys.includes(k);
    const groups = automaticEmailGroupsFor({ classes: false, appointments: false, projects: true, has: has(['billing:quotes.generate'] as FeatureKey[]) });
    expect(groups.map((g) => g.group)).toEqual(['projects', 'payments']);
    expect(groups[0].keys).not.toContain('gallery_ready');
    expect(AUTOMATIC_EMAILS.length).toBeGreaterThan(0);
  });

  it('every wording key the screens build exists in EN and HE', () => {
    const modes: NotificationModes[] = [...MIXES, { classes: false, appointments: false, projects: true }, { classes: false, appointments: false, projects: false }, { classes: true, appointments: false, projects: true }];
    for (const file of [en, he] as const) {
      const blast = (file as { legal: { blast: Record<string, string> } }).legal.blast;
      for (const m of modes) expect(blast[`service_hint_${workModesKey(m)}`], workModesKey(m)).toBeTruthy();
      const names = (file as unknown as { notification_names: Record<string, string> }).notification_names;
      for (const key of LOGGED_EMAIL_NAME_KEYS) expect(names[key], key).toBeTruthy();
      const groups = (file as unknown as { pages: { notifications: { groups: Record<string, string> } } }).pages.notifications.groups;
      for (const g of ['title', 'description', 'classes', 'appointments', 'projects', 'payments']) expect(groups[g], g).toBeTruthy();
    }
  });
});

describe('History', () => {
  it('shows each email by its plain name, never its code', async () => {
    const logs = [
      { id: '1', template_name: 'class_reminder_morning', recipient_email: 'a@example.com', channel: 'email', status: 'sent', sent_at: '2026-12-24T08:00:00Z' },
      { id: '2', template_name: 'something_new', recipient_email: 'b@example.com', channel: 'email', status: 'sent', sent_at: '2026-12-24T08:00:00Z' },
    ];
    renderInApp(
      <NotificationLogTable logs={logs as never} sortField="sent_at" sortOrder="desc" onSort={() => undefined} onSelectLog={() => undefined} />,
    );
    expect(screen.getByText('Class reminder')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Email' })).toBeInTheDocument();
    expect(screen.queryByText('class_reminder_morning')).toBeNull();
    expect(loggedEmailNameKey('admin_announcement')).toBe('announcement');
    expect(i18n.t('notification_names.announcement', { lng: 'he' })).toBe('הודעה ללקוחות');
  });
});

describe('the confirmation email for something that is not a class', () => {
  const base = {
    schoolName: 'Studio',
    recipientName: 'Dana',
    studentName: 'Dana',
    showStudentRow: false,
    className: 'Two-hour session',
    paymentSummary: { amountFormatted: '₪100.00', paidOnFormatted: 'Monday', paymentMethodLabel: 'Cash' },
    pendingWaiver: false,
    primaryColor: '#2563eb',
    accentColor: '#dc2626',
  };

  it('says booking, never enrolment or class, in EN and HE', async () => {
    const { renderEnrolmentConfirmationHtml, buildEnrolmentConfirmationSubject } = await import(
      '../../../../supabase/functions/_shared/render-enrolment-confirmation-email.ts'
    );
    const enHtml = renderEnrolmentConfirmationHtml({ ...base, language: 'en', isBooking: true });
    expect(enHtml).toContain('Your booking of');
    expect(enHtml).toContain('>Details<');
    expect(enHtml).not.toMatch(/\b(enrolment|Class details|Class)\b/);
    expect(enHtml).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(buildEnrolmentConfirmationSubject('en', 'Studio', true)).toBe('Your booking at Studio');
    const heHtml = renderEnrolmentConfirmationHtml({ ...base, language: 'he', isBooking: true });
    expect(heHtml).toContain('ההזמנה שלך של');
    expect(heHtml).not.toMatch(/הרשמה|החוג|>חוג</);
    expect(buildEnrolmentConfirmationSubject('he', 'Studio', true)).toBe('ההזמנה שלך ב-Studio');
  });

  it('keeps the class wording for a class', async () => {
    const { renderEnrolmentConfirmationHtml, buildEnrolmentConfirmationSubject } = await import(
      '../../../../supabase/functions/_shared/render-enrolment-confirmation-email.ts'
    );
    const html = renderEnrolmentConfirmationHtml({ ...base, language: 'en' });
    expect(html).toContain('Class details');
    expect(html).toContain('Your enrolment in');
    expect(html).not.toMatch(/\{\{[A-Z_]+\}\}/);
    expect(buildEnrolmentConfirmationSubject('en', 'Studio')).toBe('Your enrolment at Studio');
  });
});
