/**
 * Prevention for the 26 Dec 2026 bug: a signed-in client's name was never pre-filled,
 * because the hand-written UserProfile type promised `full_name` and get_my_profile()
 * never returned it. UserProfile must come from the generated get_my_profile() row,
 * so reading a field the database doesn't return is a type error, not an empty value.
 */
import { describe, it, expect, expectTypeOf } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Database } from '@shared/database.types';
import type { UserProfile } from '@/types/auth';

type ProfileRow = Database['public']['Functions']['get_my_profile']['Returns'][number];

describe('UserProfile comes from the database', () => {
  it('every UserProfile field is a field get_my_profile() returns', () => {
    expectTypeOf<keyof UserProfile>().toEqualTypeOf<keyof ProfileRow>();
  });

  it('the profile read returns the person name the forms pre-fill', () => {
    expectTypeOf<ProfileRow>().toHaveProperty('full_name');
  });

  it('auth.ts derives UserProfile from the generated row, not a hand-written list', () => {
    const src = readFileSync(resolve(__dirname, '../types/auth.ts'), 'utf8');
    const block = src.slice(src.indexOf('export type UserProfile'));
    expect(src).toContain("Database['public']['Functions']['get_my_profile']['Returns'][number]");
    expect(block.slice(0, block.indexOf('};'))).not.toMatch(/\b(full_name|avatar_url|email)\??:/);
  });
});
