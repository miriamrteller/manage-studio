/**
 * Pins the exact English and Hebrew of the emails OpalSwift writes to clients and studios, so
 * moving their wording out of the code and into the translation files changes no word.
 * Each case runs in every language; the output is compared with client-email-wording.snap.txt.
 * If wording is meant to change, update the file with: pnpm -C apps/web test client-email-wording -u
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_LANGUAGES, type Language } from '@shared/i18n/languages';
import {
  enrolReminderEmail,
  enrolStandardTextFor,
  formLinkEmail,
  joinChildNames,
  standardEmailWords,
  studioLinkEmail,
  websiteInstructionsEmail,
} from '@shared/leadShare';
import { resolveStudioWords } from '@shared/config/studio-words';
import { EMAIL_TEXT_KEYS } from '@shared/emailTexts';
import { autoEmailStartersFor, buildAutoEmail } from '@shared/autoEmails';
import { bookingBalanceLabel } from '@shared/packageBooking';
import {
  buildClientDeliveredEmail,
  buildClientPayDirectEmail,
  buildClientProofReminderEmail,
  buildClientShopLinkEmail,
  buildStudioOrderEmail,
  buildStudioProofEmail,
} from '../../../../supabase/functions/_shared/photo-shop/email-copy.ts';
import {
  buildBuyerShopOrderPlacedEmail,
  buildFamilyShopOrderReadyEmail,
  buildStudioShopOrderPaidEmail,
  buildStudioShopOrderSentInEmail,
} from '../../../../supabase/functions/_shared/studio-shop/email-copy.ts';
import {
  buildClientEnrolThanksEmail,
  buildClientFormSignedEmail,
  buildClientProofThanksEmail,
} from '../../../../supabase/functions/_shared/client-thanks/copy.ts';
import {
  buildClientPaymentProofReminderEmail,
  buildStudioPaymentProofEmail,
} from '../../../../supabase/functions/_shared/pay-direct/email-copy.ts';

import { bookingChangedStudioEmail, bookingMovedClientEmail, bookingWhen } from '../../../../supabase/functions/_shared/booking-change.ts';
import { classMoveEmail, whenText } from '../../../../supabase/functions/_shared/class-move.ts';
import {
  familyMorningReminderEmail,
  familyNoClassEmail,
  formatClassTime,
  formatDay,
  joinNames,
  morningReminderEmail,
  noClassEmail,
} from '../../../../supabase/functions/_shared/class-reminders.ts';
import { trialEmail } from '../../../../supabase/functions/_shared/trial-reminders.ts';
import { trialEmail as platformTrialEmail } from '../../../../supabase/functions/_shared/platform-trial-emails.ts';
import { pauseEmail } from '../../../../supabase/functions/_shared/platform-pause-emails.ts';
import { buildPlatformCardOrder, helpPartLine } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing.ts';
import { buildPlatformTokenCharge, declineEmail } from '../../../../supabase/functions/_shared/payments/takbull/platform-billing-charge.ts';
import { renewalReminderEmail } from '../../../../supabase/functions/_shared/payments/takbull/platform-renewal-reminder.ts';
import {
  buildingEmail,
  declinedEmail,
  finalPlanEmail,
  liveEmail,
  planEmail,
  receivedEmail,
} from '../../../../supabase/functions/_shared/ideas/copy.ts';
import { jobPaymentLinkCopy } from '../../../../supabase/functions/_shared/jobs/send-request-link-email.ts';
import { digestEmail } from '../../../../supabase/functions/_shared/crm-contract/lead-digest.ts';
import { composeLoginEmailChangedNotice } from '../../../../supabase/functions/send-auth-email/compose.ts';
import { payDirectHow, payDirectWaysText } from '../../../../supabase/functions/_shared/photo-shop/pay-direct.ts';
import { photoOrderLabel } from '../../../../supabase/functions/_shared/photo-shop/order-items.ts';
import { buildAdminCompletionLinkEmailCopy } from '../../../../supabase/functions/_shared/enrolment-payment-email.ts';
import { renderClientDocumentEmail } from '../../../../supabase/functions/_shared/payments/send-payment-document-client-email.ts';
import { buildCardLinkEmailCopy } from '../../../../supabase/functions/_shared/payments/card-link.ts';
import { trialSignEmailText } from '../../../../supabase/functions/_shared/lead-trial.ts';
import {
  payLaterHtml,
  payLaterSubject,
  releasedHtml,
  releasedSubject,
  reminderHtml,
  reminderSubject,
} from '../../../../supabase/functions/_shared/scheduling-hold-emails.ts';
import { jewishDate } from '../../../../supabase/functions/_shared/bilingual-email.ts';
import { renderOfflineInstructionsBlock, renderPaymentReminderHtml } from '../../../../supabase/functions/_shared/render-payment-email.ts';
import {
  buildEnrolmentUnpaidEmailCopy,
  buildRenewalDunningEmailCopy,
  classForChild,
} from '../../../../supabase/functions/_shared/collections/build-dunning-email-context.ts';

type Case = { name: string; render: (language: Language) => unknown };

const WORDS = { message: { en: 'Our own words.', he: 'המילים שלנו.' }, signoff: { en: 'Dana', he: 'דנה' } };

/** One case per builder and input variant. Add cases here before moving a builder's wording. */
const photos = [
  { fileName: 'IMG_1.jpg', key: 'a1' },
  { fileName: 'IMG_2.jpg', key: 'b2' },
];
const lines = [
  { name: 'Leotard', size: '8-10', quantity: 1 },
  { name: 'Tights', size: 'One size', quantity: 2 },
];
const words = { message: 'Thanks for coming!', signoff: 'Dana' };

const CASES: Case[] = [
  // Photo shop
  ...[false, true].flatMap((payInCash) =>
    [null, 'by Bit'].map((payHow) => ({
      name: `photo shop: studio order, cash ${payInCash}, payHow ${payHow}`,
      render: (language: Language) =>
        buildStudioOrderEmail({ language, clientName: 'Noa Levi', totalFormatted: '₪120', photos, shootUrl: 'https://x.test/shoot', payInCash, payHow }),
    })),
  ),
  ...[1, 3].flatMap((photoCount) =>
    [false, true].map((asksForProof) => ({
      name: `photo shop: client pay direct, ${photoCount} photos, asks for proof ${asksForProof}`,
      render: (language: Language) =>
        buildClientPayDirectEmail({ language, studioName: 'Studio Ray', photoCount, totalFormatted: '₪120', ways: 'Bit: 050-0000000', asksForProof, payUrl: 'https://x.test/pay' }),
    })),
  ),
  ...[1, 3].flatMap((photoCount) =>
    [false, true].map((asksForProof) => ({
      name: `photo shop: client proof reminder, ${photoCount} photos, asks for proof ${asksForProof}`,
      render: (language: Language) =>
        buildClientProofReminderEmail({ language, studioName: 'Studio Ray', photoCount, totalFormatted: '₪120', ways: 'Bit: 050-0000000', asksForProof, payUrl: 'https://x.test/pay' }),
    })),
  ),
  ...[1, 3].flatMap((photoCount) =>
    ['', 'by Bit'].map((payHow) => ({
      name: `photo shop: studio proof, ${photoCount} photos, payHow "${payHow}"`,
      render: (language: Language) =>
        buildStudioProofEmail({ language, clientName: 'Noa Levi', photoCount, totalFormatted: '₪120', payHow, shootUrl: 'https://x.test/shoot' }),
    })),
  ),
  ...[1, 3].flatMap((photoCount) =>
    [undefined, words, { message: '', signoff: '' }].map((w, n) => ({
      name: `photo shop: client delivered, ${photoCount} photos, words ${n}`,
      render: (language: Language) =>
        buildClientDeliveredEmail({ language, studioName: 'Studio Ray', photoCount, downloadUrl: 'https://x.test/dl', portalUrl: 'https://x.test/portal', words: w }),
    })),
  ),
  ...[1, 7].flatMap((days) =>
    [undefined, words].map((w, n) => ({
      name: `photo shop: client shop link, ${days} days, words ${n}`,
      render: (language: Language) =>
        buildClientShopLinkEmail({ language, studioName: 'Studio Ray', url: 'https://x.test/shop', days, words: w, studioWords: resolveStudioWords({}, 'photographer') }),
    })),
  ),
  // Studio shop
  {
    name: 'studio shop: studio order paid',
    render: (language) => buildStudioShopOrderPaidEmail({ language, forName: 'Maya', totalFormatted: '₪200', lines, shopUrl: 'https://x.test/shop' }),
  },
  {
    name: 'studio shop: family order ready',
    render: (language) => buildFamilyShopOrderReadyEmail({ language, studioName: 'Studio Ray', forName: 'Maya', lines, portalUrl: 'https://x.test/portal' }),
  },
  ...[true, false].map((payByCash) => ({
    name: `studio shop: buyer order placed, cash ${payByCash}`,
    render: (language: Language) =>
      buildBuyerShopOrderPlacedEmail({ language, studioName: 'Studio Ray', buyerName: 'Noa', totalFormatted: '₪200', lines, payByCash, payUrl: payByCash ? null : 'https://x.test/pay' }),
  })),
  ...[null, '050-0000000'].map((buyerPhone) => ({
    name: `studio shop: studio order sent in, phone ${buyerPhone}`,
    render: (language: Language) =>
      buildStudioShopOrderSentInEmail({ language, buyerName: 'Noa', buyerEmail: 'noa@x.test', buyerPhone, totalFormatted: '₪200', lines, shopUrl: 'https://x.test/shop' }),
  })),
  // Thank-you emails
  ...['', 'Noa'].flatMap((recipientName) =>
    ['', '₪90'].map((totalFormatted) => ({
      name: `thanks: proof, name "${recipientName}", total "${totalFormatted}"`,
      render: (language: Language) =>
        buildClientProofThanksEmail({ language, studioName: 'Studio Ray', recipientName, what: 'Ballet', totalFormatted }),
    })),
  ),
  ...(['send_proof', 'pay_studio', 'proof_sent'] as const).flatMap((stage) =>
    [null, 'Maya'].flatMap((studentName) =>
      [
        { totalFormatted: '', payHow: '', classDetails: {} },
        { totalFormatted: '₪90', payHow: 'by Bit', classDetails: { day: 'Monday', time: '16:00', startDate: '1 Sept' } },
      ].map((rest, n) => ({
        name: `thanks: enrol, ${stage}, student ${studentName}, details ${n}`,
        render: (language: Language) =>
          buildClientEnrolThanksEmail({ language, studioName: 'Studio Ray', recipientName: 'Noa', studentName, className: 'Ballet 1', stage, payUrl: 'https://x.test/pay', ...rest }),
      })),
    ),
  ),
  ...[null, 'Maya'].flatMap((studentName) =>
    [true, false].map((healthDeclaration) => ({
      name: `thanks: form signed, student ${studentName}, health ${healthDeclaration}`,
      render: (language: Language) =>
        buildClientFormSignedEmail({ language, studioName: 'Studio Ray', recipientName: 'Noa', studentName, healthDeclaration }),
    })),
  ),
  // Pay direct
  ...['', 'by Bit'].map((payHow) => ({
    name: `pay direct: studio proof, payHow "${payHow}"`,
    render: (language: Language) =>
      buildStudioPaymentProofEmail({ language, clientName: 'Noa Levi', what: 'Ballet', totalFormatted: '₪90', payHow, proofsUrl: 'https://x.test/proofs' }),
  })),
  ...['', '₪90'].map((totalFormatted) => ({
    name: `pay direct: client proof reminder, total "${totalFormatted}"`,
    render: (language: Language) =>
      buildClientPaymentProofReminderEmail({ language, studioName: 'Studio Ray', what: 'Ballet', totalFormatted, ways: 'Bit: 050-0000000', payUrl: 'https://x.test/pay' }),
  })),
  // Bookings moved or cancelled
  {
    name: 'booking: when',
    render: (language) => bookingWhen('2026-12-24T08:00:00Z', '2026-12-24T09:30:00Z', language),
  },
  ...[null, { message: { en: 'See you soon', he: 'נתראה בקרוב' }, signoff: { en: 'Dana', he: 'דנה' } }].flatMap((w, n) =>
    [
      { clientName: null, service: null, location: null },
      { clientName: 'Noa', service: 'Haircut', location: 'Main St 1' },
    ].map((rest, m) => ({
      name: `booking: moved client email, words ${n}, details ${m}`,
      render: (language: Language) =>
        bookingMovedClientEmail({ lang: language, studio: 'Studio Ray', oldWhen: 'Mon 10:00', newWhen: 'Tue 11:00', words: w, ...rest }),
    })),
  ),
  ...(['moved', 'cancelled'] as const).flatMap((action) =>
    [null, 'Noa'].map((clientName) => ({
      name: `booking: changed studio email, ${action}, client ${clientName}`,
      render: (language: Language) =>
        bookingChangedStudioEmail({ lang: language, action, clientName, service: clientName ? 'Haircut' : null, oldWhen: 'Mon 10:00', newWhen: action === 'moved' ? 'Tue 11:00' : null }),
    })),
  ),
  // Class moves
  {
    name: 'class move: when',
    render: (language) => [whenText({ name: 'Ballet', day_of_week: 1, start_time: '16:00:00', location: 'Hall A' }, language), whenText({ name: 'Ballet', day_of_week: null, start_time: null, location: null }, language)],
  },
  ...[null, { message: { en: 'See you there', he: 'נתראה שם' }, signoff: { en: 'Dana', he: 'דנה' } }].flatMap((words, n) =>
    [
      { parentName: null, studentName: null },
      { parentName: 'Noa', studentName: 'Maya' },
    ].map((names, m) => ({
      name: `class move: email, words ${n}, names ${m}`,
      render: () =>
        classMoveEmail({
          ...names,
          from: { name: 'Ballet 1', day_of_week: 1, start_time: '16:00:00', location: 'Hall A' },
          to: { name: 'Ballet 2', day_of_week: 3, start_time: '17:30:00', location: null },
          studio: 'Studio Ray',
          words,
        }),
    })),
  ),
  // Class reminders
  {
    name: 'class reminders: time, day, names',
    render: (language) => [
      formatClassTime('16:30:00', language),
      formatDay('2026-12-24', language),
      joinNames(['Maya'], language),
      joinNames(['Maya', 'Ori'], language),
      joinNames(['Maya', 'Ori', 'Tal'], language, 'for '),
      jewishDate('2026-12-24', language),
    ],
  },
  ...[null, 'Noa'].flatMap((parentName) =>
    [null, 'Maya'].flatMap((studentName) =>
      [
        { endTime: null, location: null, wear: '' },
        { endTime: '17:15:00', location: 'Hall A', wear: 'Black leotard' },
      ].map((rest, n) => ({
        name: `class reminders: morning, parent ${parentName}, student ${studentName}, details ${n}`,
        render: (language: Language) =>
          morningReminderEmail({ lang: language, parentName, studentName, className: 'Ballet 1', date: '2026-12-24', startTime: '16:30:00', studio: 'Studio Ray', ...rest }),
      })),
    ),
  ),
  ...[null, 'Maya'].map((studentName) => ({
    name: `class reminders: no class, student ${studentName}`,
    render: (language: Language) =>
      noClassEmail({ lang: language, parentName: 'Noa', studentName, className: 'Ballet 1', date: '2026-12-24', studio: 'Studio Ray' }),
  })),
  ...['', 'Black leotard'].map((wear) => ({
    name: `class reminders: family morning, wear "${wear}"`,
    render: (language: Language) =>
      familyMorningReminderEmail({
        lang: language,
        parentName: 'Noa',
        date: '2026-12-24',
        classes: [
          { studentName: 'Maya', className: 'Ballet 1', startTime: '16:30:00', endTime: '17:15:00', location: 'Hall A' },
          { studentName: 'Ori', className: 'Jazz', startTime: '17:30:00', endTime: null, location: null },
          { studentName: null, className: 'Pilates', startTime: '19:00:00', endTime: null, location: null },
        ],
        wear,
        studio: 'Studio Ray',
      }),
  })),
  {
    name: 'class reminders: family no class',
    render: (language) =>
      familyNoClassEmail({
        lang: language,
        parentName: null,
        date: '2026-12-24',
        classes: [
          { studentName: 'Maya', className: 'Ballet 1', startTime: '16:30:00', endTime: null, location: null },
          { studentName: 'Ori', className: 'Jazz', startTime: '17:30:00', endTime: null, location: null },
        ],
        studio: 'Studio Ray',
      }),
  },
  // Trial class
  ...(['morning', 'booked'] as const).flatMap((kind) =>
    [true, false].flatMap((isToday) =>
      [
        { parentName: null, childName: null, signLink: null, location: null, words: null, endTime: null },
        {
          parentName: 'Noa',
          childName: 'Maya',
          signLink: 'https://x.test/sign',
          location: 'Hall A',
          locationHe: 'אולם א',
          classNameHe: 'בלט 1',
          endTime: '17:15:00',
          words: { message: { en: 'Welcome!', he: 'ברוכים הבאים!' }, signoff: { en: 'Dana', he: 'דנה' } },
        },
        { parentName: 'Noa', childName: 'Maya', signLink: 'https://x.test/sign', location: null, words: null, endTime: null },
        { parentName: null, childName: null, signLink: 'https://x.test/sign', location: null, words: null, endTime: null },
        { parentName: 'Noa', childName: 'Maya', signLink: null, location: null, words: null, endTime: null },
        { parentName: null, childName: 'Maya', signLink: null, location: null, words: { message: { en: 'Welcome!', he: 'ברוכים הבאים!' }, signoff: { en: '', he: '' } }, endTime: null },
      ].map((rest, n) => ({
        name: `trial: ${kind}, today ${isToday}, details ${n}`,
        render: () =>
          trialEmail(
            { className: 'Ballet 1', date: '2026-12-24', startTime: '16:30:00', wearEn: 'Comfy clothes', wearHe: 'בגדים נוחים', studio: 'Studio Ray', isToday, ...rest },
            kind,
          ),
      })),
    ),
  ),
  // Held booking times
  ...[null, 'Noa Levi'].map((name) => ({
    name: `booking hold: name ${name}`,
    render: (language: Language) => [
      reminderSubject(language, 'Studio Ray'),
      reminderHtml(language, 'Studio Ray', name, '2026-12-24T14:30:00Z', 'https://x.test/book'),
      payLaterSubject(language),
      payLaterHtml(language, 'Studio Ray', name, '2026-12-24T14:30:00Z', 'https://x.test/pay'),
      releasedSubject(language, 'Studio Ray'),
      releasedHtml(language, 'Studio Ray', name, '2026-12-24T14:30:00Z', 'https://x.test/book'),
    ],
  })),
  // Payment documents and card links
  ...([null, 'receipt', 'invoice_receipt'] as const).flatMap((documentKind) =>
    [null, 'cash', 'bank_transfer', 'bit', 'card'].map((paymentMethod, n) => ({
      name: `payment document: ${documentKind}, method ${paymentMethod}`,
      render: (language: Language) =>
        renderClientDocumentEmail({
          language,
          studioName: 'Studio Ray',
          recipientName: n % 2 ? 'Noa' : '',
          amount: '₪100',
          paymentMethod,
          docNumber: '1001',
          docUrl: n % 2 ? '' : 'https://x.test/doc',
          documentKind,
        }),
    })),
  ),
  {
    name: 'card link email',
    render: (language) => buildCardLinkEmailCopy({ language, studentName: 'Maya', className: 'Ballet 1', month: 'December 2026' }),
  },
  {
    name: 'trial sign email',
    render: (language) => trialSignEmailText(language, { name: 'Noa', studio: 'Studio Ray', link: 'https://x.test/sign' }),
  },
  {
    name: 'pay direct: ways',
    render: (language) => [
      payDirectHow(language, ['bit']),
      payDirectHow(language, ['bit', 'bank']),
      payDirectHow(language, ['bit', 'bank', 'cash', 'cheque']),
      payDirectWaysText(language, {
        ways: [
          { method: 'bit', details: '050-0000000' },
          { method: 'bank', details: 'Bank 12, branch 345' },
          { method: 'cash', details: '' },
          { method: 'cheque', details: 'To Studio Ray' },
        ],
      } as Parameters<typeof payDirectWaysText>[1]),
    ],
  },
  {
    name: 'photo order label',
    render: (language) => [photoOrderLabel(3, language), photoOrderLabel(3, language, 1), photoOrderLabel(0, language, 2)],
  },
  {
    name: 'enrolment completion link email',
    render: (language) => buildAdminCompletionLinkEmailCopy({ language, studentName: 'Maya', className: 'Ballet 1', dueDate: '30/12/2026' }),
  },
  {
    name: 'booking pay link email',
    render: (language) =>
      buildAdminCompletionLinkEmailCopy({ language, studentName: 'Maya', className: 'Haircut', dueDate: '30/12/2026', booking: true }),
  },
  {
    name: 'login email changed notice',
    render: (language) =>
      composeLoginEmailChangedNotice({
        tenant: { name: 'Studio Ray', language } as Parameters<typeof composeLoginEmailChangedNotice>[0]['tenant'],
        newEmail: 'new@x.test',
      }),
  },
  // Lead links (leadShare)
  { name: 'lead: standard words', render: () => EMAIL_TEXT_KEYS.map((key) => standardEmailWords(key, 'Studio Ray', resolveStudioWords({}, 'photographer'))) },
  { name: 'lead: enrol standard text', render: () => [enrolStandardTextFor('Studio Ray', 'Maya'), joinChildNames(['Maya'], false), joinChildNames(['Maya', 'Ori', 'Tal'], false), joinChildNames(['Maya', 'Ori', 'Tal'], true)] },
  ...[null, 'Noa'].flatMap((recipientName) =>
    [null, WORDS].map((words, n) => ({
      name: `lead: form link, name ${recipientName}, words ${n}`,
      render: (language: Language) => formLinkEmail({ studio: 'Studio Ray', recipientName, formUrl: 'https://x.test/form', lang: language, colour: '#123456', words }),
    })),
  ),
  ...(['class_link', 'booking_link'] as const).flatMap((kind) =>
    [[], ['Ballet 1'], ['Ballet 1', 'Jazz']].flatMap((classNames) =>
      [null, WORDS].map((words, n) => ({
        name: `lead: studio link ${kind}, classes ${classNames.length}, words ${n}`,
        render: () => studioLinkEmail({ studio: 'Studio Ray', recipientName: n ? 'Noa' : null, url: 'https://x.test/classes', kind, lang: 'en', classNames, words }),
      })),
    ),
  ),
  ...[[], ['Maya'], ['Maya', 'Ori']].flatMap((childNames) =>
    [null, WORDS].map((words, n) => ({
      name: `lead: enrol reminder, children ${childNames.length}, words ${n}`,
      render: () =>
        enrolReminderEmail({
          studio: 'Studio Ray',
          recipientName: n ? 'Noa' : null,
          url: 'https://x.test/enrol',
          classNames: n ? ['Ballet 1', 'Jazz'] : ['Ballet 1'],
          nextClass: n ? { en: 'Thursday 4:30', he: 'יום חמישי 16:30' } : null,
          stopUrl: n ? 'https://x.test/stop' : null,
          words,
          childNames,
        }),
    })),
  ),
  { name: 'lead: website instructions', render: (language) => websiteInstructionsEmail({ studio: 'Studio Ray', formOrigin: 'https://x.test', lang: language }) },
  // Studio's own automatic emails (autoEmails)
  { name: 'auto emails: starters', render: () => autoEmailStartersFor('Studio Ray', { classes: true, projects: true, appointments: true }) },
  ...[null, 'Noa Levi'].flatMap((recipientName) =>
    [false, true].map((extra) => ({
      name: `auto email: name ${recipientName}, extras ${extra}`,
      render: () =>
        buildAutoEmail({
          studio: 'Studio Ray',
          recipientName,
          words: {
            subject: { en: 'Hello there', he: extra ? 'שלום לכם' : '' },
            message: { en: 'A note.', he: 'הודעה.' },
            signoff: { en: extra ? 'Dana' : '', he: extra ? 'דנה' : '' },
          },
          forNames: extra ? ['Maya', 'Ori'] : null,
          about: extra ? { en: 'Ballet 1, Thursday', he: 'בלט 1, יום חמישי' } : null,
          marketing: extra ? { details: 'Studio Ray, 1 Main St', unsubscribeUrl: 'https://x.test/stop' } : null,
          test: extra,
        }),
    })),
  ),
  { name: 'package booking: balance label', render: (language) => [bookingBalanceLabel(language, 'Gold'), bookingBalanceLabel(language, ' ')] },
  // Studio-facing: lead follow-up digest
  ...[1, 2, 3].map((n) => ({
    name: `studio: lead digest, ${n} leads`,
    render: (language: Language) =>
      digestEmail({
        studio: 'Studio Ray',
        today: '2026-12-23',
        leadsUrl: 'https://x.test/leads',
        settingsUrl: 'https://x.test/settings',
        lang: language,
        leads: [
          { id: '1', name: 'Noa', stage: 'new', phone: '050-0000000', email: 'noa@x.test', next_follow_up_at: '2026-12-20T09:00:00Z' },
          { id: '2', name: 'Ori', stage: 'trial_booked', phone: null, email: null, next_follow_up_at: '2026-12-23T09:00:00Z' },
          { id: '3', name: 'Tal', stage: 'odd_stage', phone: null, email: 'tal@x.test', next_follow_up_at: '2026-12-23T09:00:00Z' },
        ].slice(0, n) as Parameters<typeof digestEmail>[0]['leads'],
      }),
  })),
  ...(['admin_send', 'due_soon', 'overdue'] as const).map((kind) => ({
    name: `job payment link: ${kind}`,
    render: (language: Language) => jobPaymentLinkCopy(language, kind, 'Wedding shoot', '₪1,000', '30/12/2026'),
  })),
  // Studio-facing: ideas
  {
    name: 'studio: idea emails',
    render: (language) => {
      const plan = { what: 'Sends a reminder', where: 'Settings', todo: 'Switch it on' } as Parameters<typeof planEmail>[0]['plan'];
      return [
        receivedEmail({ language, pageUrl: 'https://x.test/idea' }),
        planEmail({ language, plan, round: 0, pageUrl: 'https://x.test/idea' }),
        planEmail({ language, plan, round: 1, pageUrl: 'https://x.test/idea' }),
        finalPlanEmail({ language, plan }),
        buildingEmail(language),
        declinedEmail(language, ''),
        declinedEmail(language, 'Maybe next year.'),
        liveEmail({ language, plan, url: 'https://x.test/live' }),
        liveEmail({ language, plan: null, url: 'https://x.test/live' }),
      ];
    },
  },
  // OpalSwift's own plan emails and receipt lines (to studios)
  ...(['before', 'ended'] as const).map((stage) => ({
    name: `platform: trial email ${stage}`,
    render: (language: Language) =>
      platformTrialEmail({ stage, language, studioName: 'Studio Ray', trialEndsAt: '2027-01-06T10:00:00Z', planUrl: 'https://x.test/plan' } as Parameters<typeof platformTrialEmail>[0]),
  })),
  {
    name: 'platform: receipt lines',
    render: (language) => {
      const base = { paymentId: 'p1', language, payer: { name: 'Studio Lumen', email: null, businessNumber: null }, ipnUrl: 'https://x.test/ipn', successUrl: 'https://x.test/ok', cancelUrl: 'https://x.test/no' };
      const names = (o: unknown) =>
        JSON.stringify(o, (key, value) => (key === 'ProductName' || key === 'Description' || typeof value !== 'string' ? value : undefined));
      return [
        (['cards', 'data', 'offer'] as const).map((part) => helpPartLine(part, language)),
        names(buildPlatformCardOrder({ ...base, amountAgorot: 61800, setupAgorot: 39000, interval: 'year' } as Parameters<typeof buildPlatformCardOrder>[0])),
        names(buildPlatformCardOrder({ ...base, amountAgorot: 22900, interval: 'month', helpParts: ['cards', 'data'], helpAgorot: 9900 } as Parameters<typeof buildPlatformCardOrder>[0])),
        names(buildPlatformCardOrder({ ...base, amountAgorot: 22900 } as Parameters<typeof buildPlatformCardOrder>[0])),
        names(buildPlatformCardOrder({ ...base, amountAgorot: 100, cardCheck: true } as Parameters<typeof buildPlatformCardOrder>[0])),
        names(buildPlatformTokenCharge({ ...base, amountAgorot: 22900, interval: 'month', token: 't' } as Parameters<typeof buildPlatformTokenCharge>[0])),
        names(buildPlatformTokenCharge({ ...base, amountAgorot: 238800, interval: 'year', token: 't' } as Parameters<typeof buildPlatformTokenCharge>[0])),
      ];
    },
  },
  ...['2027-01-10', null].map((nextTryOn) => ({
    name: `platform: card declined, next try ${nextTryOn}`,
    render: (language: Language) => declineEmail({ language, studioName: 'Studio Ray', amountAgorot: 22900, nextTryOn, dueOn: '2027-01-03', settingsUrl: 'https://x.test/settings' }),
  })),
  {
    name: 'platform: card declined, last try, no due day',
    render: (language: Language) => declineEmail({ language, studioName: 'Studio Ray', amountAgorot: 22900, nextTryOn: null, settingsUrl: 'https://x.test/settings' }),
  },
  // The gentle pause steps (owner, 31 Dec 2026): every email, for each reason.
  ...(['trial', 'cancelled', 'unpaid'] as const).flatMap((reason) =>
    (['stopped', 'check_in', 'newWork_soon', 'newWork', 'admin_soon', 'admin', 'bookings_soon', 'bookings'] as const)
      .filter((email) => email !== 'stopped' || reason === 'cancelled')
      .map((email) => ({
        name: `platform: pause email ${email}, ${reason}`,
        render: (language: Language) =>
          pauseEmail({ email, reason, language, studioName: 'Studio Ray', stoppedAt: Date.parse('2027-01-06T10:00:00Z'), planUrl: 'https://x.test/plan' }),
      }))),
  ...['4242', null].map((last4) => ({
    name: `platform: yearly renewal reminder, card ${last4}`,
    render: (language: Language) =>
      renewalReminderEmail({ language, studioName: 'Studio Ray', renewsOn: '2027-01-20', amountAgorot: 238800, last4, planUrl: 'https://x.test/plan' }),
  })),
  // Payment reminders
  {
    name: 'payment: offline instructions block',
    render: (language) => [renderOfflineInstructionsBlock(language, null, '#123456'), renderOfflineInstructionsBlock(language, 'Pay at reception', '#123456')],
  },
  ...[
    {},
    { intro: 'Custom intro.', ctaButton: 'Custom button' },
    { intro: 'Custom intro.', offline: { instructions: null } },
    { offline: { instructions: 'Pay at reception' } },
  ].map((extra, n) => ({
    name: `payment: reminder html ${n}`,
    render: (language: Language) => renderPaymentReminderHtml({ language, schoolName: 'Studio Ray', recipientName: 'Noa', amountFormatted: '₪100', className: 'Ballet 1', dueDate: '30/12/2026', paymentUrl: 'https://x.test/pay', description: 'Ballet 1', primaryColor: '#111111', accentColor: '#222222', ...extra }),
  })),
  {
    name: 'dunning: class for child',
    render: (language) => [classForChild('Ballet 1', 'Maya', language), classForChild('Ballet 1', null, language)],
  },
  ...[1, 2, 3].flatMap((attemptCount) =>
    [null, 'Maya'].map((childName) => ({
      name: `dunning: renewal, attempt ${attemptCount}, child ${childName}`,
      render: (language: Language) =>
        buildRenewalDunningEmailCopy({ language, className: 'Ballet 1', studentName: 'Maya Levi', childName, attemptCount, nextActionAt: attemptCount < 3 ? '2026-12-30T08:00:00Z' : null }),
    })),
  ),
  ...[1, 2, 3].flatMap((attemptCount) =>
    [undefined, { cancelAfterDays: 7 }].map((offline, n) => ({
      name: `dunning: enrolment unpaid, attempt ${attemptCount}, offline ${n}`,
      render: (language: Language) =>
        buildEnrolmentUnpaidEmailCopy({ language, className: 'Ballet 1', studentName: 'Maya Levi', childName: 'Maya', attemptCount, dueDate: '2026-12-30', offline }),
    })),
  ),
];

function show(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    return Object.entries(value)
      .map(([key, part]) => `[${key}]\n${typeof part === 'string' ? part : JSON.stringify(part, null, 2)}`)
      .join('\n');
  }
  return JSON.stringify(value);
}

describe('client and studio email wording', () => {
  // Some emails show today's date (the last renewal reminder says "paused on <today>"), so the
  // clock is pinned: without it the snapshot fails on every day after it was written.
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it('is word for word what it was', async () => {
    const out = CASES.flatMap(({ name, render }) =>
      SUPPORTED_LANGUAGES.map((language) => `===== ${name} [${language}]\n${show(render(language))}\n`),
    ).join('\n');
    await expect(out).toMatchFileSnapshot('./__snapshots__/client-email-wording.snap.txt');
  });
});
