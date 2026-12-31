import { describe, expect, it } from 'vitest';
import { returnToFromLocation } from '@/layouts/RouteGuards';

describe('the page someone comes back to after signing in', () => {
  it('keeps the place on the page, so an email can link to one help guide', () => {
    expect(returnToFromLocation({ pathname: '/admin/help', search: '', hash: '#help-card_payments' })).toBe('/admin/help#help-card_payments');
    expect(returnToFromLocation({ pathname: '/admin/import', search: '?from=setup', hash: '' })).toBe('/admin/import?from=setup');
  });

  it('never keeps sign-in details', () => {
    expect(returnToFromLocation({ pathname: '/admin', search: '', hash: '#access_token=abc&type=magiclink' })).toBe('/admin');
  });
});
