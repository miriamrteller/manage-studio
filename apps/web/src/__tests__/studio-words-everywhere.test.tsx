// @vitest-environment jsdom
/**
 * The word a studio picks reaches everything: every screen text, the client's emails, the studio's
 * emails, the signed contract, the import's columns and the assistant. And a studio that never
 * picked one reads its field's word.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { useTranslation } from 'react-i18next';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';
import { studioWordsOf } from '@shared/config/studio-words';
import { parseSkinRow, skinHint, skinName } from '@shared/config/skins';
import { copy } from '@shared/i18n/copy';
import { getStudioEmailStrings } from '@shared/i18n/email';
import { standardEmailWords, studioLinkEmail } from '@shared/leadShare';
import { guessClientField } from '@/features/students/import/clientImportRows';
import { renderPhotographerEmail } from '../../../../supabase/functions/_shared/photographer-emails/render.ts';
import { bookingChangedStudioEmail } from '../../../../supabase/functions/_shared/booking-change.ts';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

function Screen() {
  const { t } = useTranslation();
  return <p data-testid="text">{[t('nav.area.projects'), t('pages.jobs.new'), t('pages.client_portal.title'), t('pages.jobs.status_shot')].join(' | ')}</p>;
}
const text = () => screen.getByTestId('text').textContent;

describe('screens', () => {
  beforeEach(() => setLanguage('en'));
  it.each([
    ['generic', {}, 'Projects | New project | My bookings | Work done', 'פרויקטים | פרויקט חדש | ההזמנות שלי | בוצע'],
    ['photographer', {}, 'Shoots | New shoot | My shoots | Shot', 'צילומים | צילום חדש | הצילומים שלי | צולם'],
    ['generic', { word_choices: { project: { word: 'jobs' } } }, 'Jobs | New job | My bookings | Work done', 'עבודות | עבודה חדשה | ההזמנות שלי | בוצע'],
    ['photographer', { word_choices: { project: { word: 'events' } } }, 'Events | New event | My events | Shot', 'אירועים | אירוע חדש | האירועים שלי | צולם'],
  ] as const)('%s %j', async (kind, extra, en, he) => {
    setTenant(kind, extra);
    const { unmount } = renderInApp(<Screen />);
    expect(text()).toBe(en);
    unmount();
    await setLanguage('he');
    renderInApp(<Screen />);
    expect(text()).toBe(he);
  });
});

const jobs = { skin: 'generic', labels: { words: { project: { word: 'jobs' }, appointment: { word: 'treatments' } } } };
const events = { skin: 'photographer', labels: { words: { project: { word: 'events' } } } };
const shell = { schoolName: 'Studio', primaryColor: '#2563eb', accentColor: '#dc2626' };

describe('emails', () => {
  const subject = (key: 'shoot_reminder' | 'contract_signed_studio' | 'gallery_ready' | 'shoot_cancelled', tenant: { skin: string; labels?: unknown }, language: 'en' | 'he') =>
    renderPhotographerEmail({ key, language, ...shell, variables: { recipientName: 'Dana', clientName: 'Dana' }, vertical: tenant.skin, studioWords: studioWordsOf(tenant) });

  it('a client email says the word the client reads', () => {
    expect(subject('shoot_reminder', jobs, 'en').subject).toBe('Reminder: your booking with Studio');
    expect(subject('shoot_reminder', events, 'en').subject).toBe('Reminder: your event with Studio');
    expect(subject('shoot_reminder', { skin: 'photographer' }, 'en').subject).toBe('Reminder: your shoot with Studio');
    expect(subject('shoot_cancelled', events, 'he').subject).toBe('האירוע שלך בStudio בוטל');
    expect(subject('shoot_cancelled', jobs, 'he').subject).toBe('ההזמנה שלך בStudio בוטלה');
  });
  it('an email to the studio says its own word', () => {
    expect(subject('contract_signed_studio', jobs, 'en').html).toContain('has signed the job contract');
    expect(subject('contract_signed_studio', jobs, 'he').html).toContain('חוזה העבודה');
  });
  it('photos and gallery only for a photographer; files for everyone else', () => {
    expect(subject('gallery_ready', { skin: 'photographer' }, 'en').subject).toBe('Your gallery from Studio is ready');
    expect(subject('gallery_ready', jobs, 'en').subject).toBe('Your files from Studio are ready');
    expect(standardEmailWords('gallery_ready', 'Studio', studioWordsOf(events)).message.en).toContain('photos');
    expect(standardEmailWords('gallery_ready', 'Studio', studioWordsOf(jobs)).message.en).toContain('files');
  });
  it('no place for the word is ever left open, whichever studio it is', () => {
    for (const tenant of [jobs, events, { skin: 'photographer' }, { skin: 'generic' }, { skin: null }]) {
      for (const language of ['en', 'he'] as const) {
        for (const template of ['quote_sent', 'booking_confirmed', 'shoot_reminder', 'shoot_thank_you', 'review_request', 'appointment_confirmation', 'appointment_tenant_notification'] as const) {
          const strings = getStudioEmailStrings(language, template, tenant.skin, null, studioWordsOf(tenant));
          expect(JSON.stringify(strings), `${template} ${language}`).not.toMatch(/%[a-z_]*(project|appointment)/i);
        }
      }
    }
  });
  it('appointments: the studio\'s note, the link email and the reminder', () => {
    const studioWords = studioWordsOf(jobs);
    expect(bookingChangedStudioEmail({ lang: 'he', action: 'moved', clientName: 'דנה', service: null, oldWhen: 'א', newWhen: 'ב', studioWords }).subject).toBe('דנה הזיז/ה טיפול');
    expect(studioLinkEmail({ studio: 'Studio', url: 'https://x.test/book', kind: 'booking_link', lang: 'he', studioWords }).html).toContain('לקביעת טיפול');
    expect(copy('en', 'appointment_reminder.subject', { studio: 'Studio' }, studioWords)).toBe('Reminder: your treatment tomorrow at Studio');
    expect(copy('he', 'appointment_reminder.subject', { studio: 'Studio' })).toBe('תזכורת: התור שלכם מחר בStudio');
  });
});

describe('the client import reads the columns its page asks for', () => {
  it.each([
    ['Job', 'shoot_name'], ['Job date', 'shoot_date'], ['עבודה', 'shoot_name'], ['תאריך העבודה', 'shoot_date'], ['Project date', 'shoot_date'], ['Email', 'email'],
  ])('%s → %s', (heading, field) => {
    expect(guessClientField(heading, false, true, false, false, true, studioWordsOf(jobs).project)).toBe(field);
  });
  it('a studio without projects keeps such a column as its own', () => {
    expect(guessClientField('Job', false, false, false, false, true, studioWordsOf(jobs).project)).toBe('own');
  });
});

describe('the field for every kind of chug', () => {
  const row = { id: 'dance-studio', name_en: 'Dance studio', name_he: 'סטודיו לריקוד', hint_en: 'Classes, terms and family billing', hint_he: 'שיעורים, תקופות וחיוב משפחות', status: 'live' };
  it('is no longer only dance, and dance is one example', () => {
    const skin = parseSkinRow(row);
    expect([skinName(skin, 'en'), skinHint(skin, 'en')]).toEqual(['Classes and activities (chugim)', 'Dance, art, music, sport, drama and more']);
    expect([skinName(skin, 'he'), skinHint(skin, 'he')]).toEqual(['חוגים ושיעורים', 'ריקוד, אמנות, מוזיקה, ספורט, תיאטרון ועוד']);
  });
  it('a name the platform owner typed since is kept, and other fields are untouched', () => {
    expect(parseSkinRow({ ...row, name_en: 'Ballet schools' }).nameEn).toBe('Ballet schools');
    expect(parseSkinRow({ ...row, id: 'dance-club' }).nameEn).toBe('Dance studio');
  });
});
