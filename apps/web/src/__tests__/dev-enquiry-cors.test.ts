/**
 * Bug (25 Dec 2026, client journey walk-through): every enquiry sent on the dev website
 * failed with "Something went wrong sending your enquiry". crm-lead-capture accepts only
 * *.<APP_ROOT_DOMAIN> and CRM_CONTACTS_ALLOWED_ORIGIN, and the dev website lives on a
 * workers.dev address, which is neither. Adding it was a manual, optional set-up step.
 *
 * Fix: deploy-dev-web sets the dev project's CRM_CONTACTS_ALLOWED_ORIGIN to the address it
 * has just deployed to, on every run. This test keeps that step, and keeps it on dev only.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../../..');
const workflow = readFileSync(resolve(ROOT, '.github/workflows/deploy-dev-web.yml'), 'utf8');

describe('dev enquiry form is allowed from the dev website (bug 25 Dec 2026)', () => {
  const start = workflow.indexOf('- name: Dev enquiry forms accept the dev address');
  const rest = start >= 0 ? workflow.slice(start) : '';
  const next = rest.indexOf('- name:', 1);
  const step = next > 0 ? rest.slice(0, next) : rest;

  it('deploy-dev-web sets CRM_CONTACTS_ALLOWED_ORIGIN to the deployed dev address', () => {
    expect(step, 'the step is missing from deploy-dev-web.yml').not.toBe('');
    expect(step).toContain('CRM_CONTACTS_ALLOWED_ORIGIN');
    expect(step).toContain('"https://$DEV_HOST"');
  });

  it('only ever writes to the dev project', () => {
    expect(step).toContain('/v1/projects/$DEV_REF/secrets');
    expect(step).not.toContain('PROD_REF');
  });
});
