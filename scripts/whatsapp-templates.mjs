#!/usr/bin/env node
/**
 * Send OpalSwift's WhatsApp templates (packages/shared/src/whatsapp.ts) to Meta
 * for approval, in English and Hebrew.
 *
 *   pnpm -C packages/shared build
 *   node scripts/whatsapp-templates.mjs            # print what would be sent
 *   WHATSAPP_ACCESS_TOKEN=... WHATSAPP_BUSINESS_ACCOUNT_ID=... \
 *     node scripts/whatsapp-templates.mjs --submit # send to Meta
 *
 * POST https://graph.facebook.com/<version>/<WHATSAPP_BUSINESS_ACCOUNT_ID>/message_templates
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/utility-templates/utility-templates
 * Review can take up to 24 hours (Meta, templates overview).
 */
import {
  WHATSAPP_GRAPH_BASE,
  WHATSAPP_TEMPLATES,
  whatsAppTemplateSubmission,
} from '../packages/shared/dist/whatsapp.js';

const submit = process.argv.includes('--submit');
const token = process.env.WHATSAPP_ACCESS_TOKEN;
const waba = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
if (submit && (!token || !waba)) {
  console.error('Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID to submit.');
  process.exit(1);
}

let failed = 0;
for (const key of Object.keys(WHATSAPP_TEMPLATES)) {
  for (const language of ['en', 'he']) {
    const body = whatsAppTemplateSubmission(key, language);
    if (!submit) {
      console.log(JSON.stringify(body, null, 2));
      continue;
    }
    const res = await fetch(`${WHATSAPP_GRAPH_BASE}/${waba}/message_templates`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (res.ok) console.log(`${body.name} (${body.language}): ${out.status ?? 'submitted'}`);
    else {
      failed++;
      console.error(`${body.name} (${body.language}): ${out?.error?.message ?? res.status}`);
    }
  }
}
process.exit(failed ? 1 : 0);
