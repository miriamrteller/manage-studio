import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEAD_CHANNELS } from '@shared/leadChannels';
import {
  cameFromFromKey,
  cameFromKey,
  channelForName,
  cleanSourceName,
  leadCameFrom,
  leadColumnsFor,
  sameSourceName,
} from '@shared/clientSources';
import { RELEASES } from '@shared/releases';
import {
  buildClients,
  clientFieldKeys,
  guessClientColumns,
  newSourceNames,
} from '@/features/students/import/clientImportRows';
import { countLeadsBySource } from '@/features/client-sources/LeadSourceCounts';
import type { Cell } from '@/features/finance-admin/import/readSpreadsheet';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

/** Where clients came from (owner, 24 Dec 2026): own sources, who sent them, import, counts. */

const labels = {
  referral: [en.pages.crm.leads.channel_referral, he.pages.crm.leads.channel_referral],
  instagram: [en.pages.crm.leads.channel_instagram, he.pages.crm.leads.channel_instagram],
};

describe('came from: shared rules', () => {
  it('names match whatever their case and spaces', () => {
    expect(cleanSourceName('  Word   of mouth ')).toBe('Word of mouth');
    expect(sameSourceName('word of MOUTH', 'Word of mouth')).toBe(true);
    expect(sameSourceName('Networking', 'Network')).toBe(false);
  });

  it('a sheet word that is one of our channels, in English or Hebrew, becomes that channel', () => {
    expect(channelForName('instagram', labels)).toBe('instagram');
    expect(channelForName(' Referral ', labels)).toBe('referral');
    expect(channelForName(he.pages.crm.leads.channel_referral, labels)).toBe('referral');
    expect(channelForName('Networking', labels)).toBeNull();
    expect(channelForName('', labels)).toBeNull();
  });

  it("a lead with the studio's own name keeps channel 'other' and the source", () => {
    expect(leadColumnsFor({ channel: null, source_id: 'abc' })).toEqual({ channel: 'other', source_id: 'abc' });
    expect(leadColumnsFor({ channel: 'instagram', source_id: null })).toEqual({ channel: 'instagram', source_id: null });
    expect(leadCameFrom({ channel: 'other', source_id: 'abc' })).toEqual({ channel: null, source_id: 'abc' });
    expect(leadCameFrom({ channel: 'website', source_id: null })).toEqual({ channel: 'website', source_id: null });
  });

  it('choice keys go both ways', () => {
    for (const c of [{ channel: 'phone' as const, source_id: null }, { channel: null, source_id: 'x-1' }]) {
      expect(cameFromFromKey(cameFromKey(c)!)).toEqual(c);
    }
  });
});

describe('came from: client import', () => {
  const headers = ['Name', 'Email', 'Source', 'Referred by'];

  it('guesses the columns in English and Hebrew, only once released', () => {
    expect(guessClientColumns(headers, false, false, false, true).map((c) => c.field)).toEqual([
      'name',
      'email',
      'came_from',
      'referred_by',
    ]);
    expect(guessClientColumns(['שם', 'מקור', 'מי המליץ'], false, false, false, true).map((c) => c.field)).toEqual([
      'name',
      'came_from',
      'referred_by',
    ]);
    expect(guessClientColumns(['How did you hear about us?'], false, false, false, true)[0].field).toBe('came_from');
    expect(guessClientColumns(headers, false).map((c) => c.field)).toEqual(['name', 'email', 'skip', 'skip']);
    expect(clientFieldKeys(false, false, false, true)).toEqual(expect.arrayContaining(['came_from', 'referred_by']));
    expect(clientFieldKeys(false)).not.toContain('came_from');
  });

  it('keeps every answer, our channels as channels and the rest as written, and never leaves a row out', () => {
    const rows: Cell[][] = [
      headers,
      ['Maya Levi', 'maya@example.com', 'Word of mouth', 'Noa Cohen'],
      ['Yael Shapiro', 'yael@example.com', 'Instagram', ''],
      ['Dan Mor', '', 'networking', ''],
      ['Maya Levi', 'maya@example.com', 'Referral fee', 'Someone else'],
      ['No Source', '', '', ''],
    ];
    const columns = guessClientColumns(headers, false, false, false, true);
    const built = buildClients(rows, 0, {
      columns,
      families: false,
      dateOrder: 'day',
      familyName: (n) => n,
      channelFor: (name) => channelForName(name, labels),
    });
    expect(built.clients.map((c) => [c.name, c.came_from, c.came_from_channel, c.referred_by])).toEqual([
      ['Maya Levi', 'Word of mouth', undefined, 'Noa Cohen'],
      ['Yael Shapiro', undefined, 'instagram', undefined],
      ['Dan Mor', 'networking', undefined, undefined],
      ['No Source', undefined, undefined, undefined],
    ]);
    expect(built.problems.filter((p) => p.code !== 'repeat')).toEqual([]);
    expect(newSourceNames(built.clients, ['Networking'])).toEqual(['Word of mouth']);
  });
});

describe('came from: leads counts', () => {
  it('counts this year only, most first, own names apart from channels', () => {
    const leads = [
      { channel: 'other', source_id: 's1', created_at: '2026-03-01T10:00:00Z' },
      { channel: 'other', source_id: 's1', created_at: '2026-05-01T10:00:00Z' },
      { channel: 'instagram', source_id: null, created_at: '2026-06-01T10:00:00Z' },
      { channel: 'instagram', source_id: null, created_at: '2025-06-01T10:00:00Z' },
    ];
    expect(countLeadsBySource(leads, 2026).map((r) => [r.key, r.count])).toEqual([
      ['s:s1', 2],
      ['c:instagram', 1],
    ]);
  });
});

describe('came from: one list of channels', () => {
  const migration = readdirSync(resolve(__dirname, '../../../../supabase/migrations')).find((f) =>
    f.endsWith('_where_clients_came_from.sql'),
  )!;
  const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations', migration), 'utf8');

  it("the database's channel checks list exactly LEAD_CHANNELS", () => {
    const lists = [...sql.matchAll(/IN \(\s*('email'[^)]*)\)/g)].map((m) =>
      [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]),
    );
    expect(lists.length).toBeGreaterThanOrEqual(3);
    for (const list of lists) expect(list).toEqual([...LEAD_CHANNELS]);
  });

  it('a re-import only fills empty fields (never overwrites)', () => {
    expect(sql).toMatch(/came_from_channel IS NULL AND p\.came_from_source_id IS NULL/);
    expect(sql).toMatch(/referred_by_person_id IS NULL AND p\.referred_by_name IS NULL/);
  });

  it('is on the release list with words in English and Hebrew', () => {
    expect(RELEASES.some((r) => r.id === 'came_from')).toBe(true);
    expect(en.whats_new.items.came_from.title).toBeTruthy();
    expect(he.whats_new.items.came_from.title).toBeTruthy();
  });
});
