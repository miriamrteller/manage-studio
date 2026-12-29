/// <reference types="vite/client" />

/**
 * Dev website only: one address for every test studio.
 *
 * The live app finds the studio from the address (creativeballet.opalswift.com). The free
 * Cloudflare address of the dev website has no per-studio part, so there the studio is
 * picked from a list instead and remembered in this browser.
 *
 * On only when the build sets VITE_DEV_STUDIO_PICKER (a comma-separated list of test studio
 * subdomains, one per skin). The production release refuses that variable, so a live build
 * never has the picker.
 */

import { appRootHostname, tenantOrigin } from './tenantUrl';
import { localStore, sessionStore, type SafeStorage } from '@/lib/browserStorage';

const STORAGE_KEY = 'opalswift.devStudio';
/** Stored instead of a studio when the OpalSwift platform pages (sign-up, welcome) are chosen. */
export const DEV_PLATFORM_CHOICE = '__platform__';

const SUBDOMAIN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** Parses the configured list: trimmed, lower-case, valid subdomains, no repeats. */
export function parseDevStudioList(raw: string | undefined | null): string[] {
  const out: string[] = [];
  for (const part of (raw ?? '').split(',')) {
    const s = part.trim().toLowerCase();
    if (s && SUBDOMAIN_RE.test(s) && !out.includes(s)) out.push(s);
  }
  return out;
}

/** The test studios offered in the picker; empty when the picker is off. */
export function devStudioList(): string[] {
  return parseDevStudioList(import.meta.env.VITE_DEV_STUDIO_PICKER as string | undefined);
}

export function isDevStudioPickerOn(): boolean {
  return devStudioList().length > 0;
}

/** Picker on, and this is the dev website's single address (the root itself). */
export function isDevPickerActive(): boolean {
  if (typeof window === 'undefined' || !isDevStudioPickerOn()) return false;
  return window.location.hostname.trim().toLowerCase().replace(/\.$/, '') === appRootHostname();
}

function storage(kind: 'local' | 'session'): SafeStorage {
  return kind === 'local' ? localStore : sessionStore;
}

function isValidChoice(value: string | null | undefined): value is string {
  return value === DEV_PLATFORM_CHOICE || (!!value && SUBDOMAIN_RE.test(value));
}

/** Remembers a choice for this tab, and as the starting studio for the next new tab. */
function rememberChoice(choice: string): void {
  storage('session')?.setItem(STORAGE_KEY, choice);
  storage('local')?.setItem(STORAGE_KEY, choice);
}

/**
 * The current choice: a studio subdomain, DEV_PLATFORM_CHOICE, or null (nothing picked yet).
 *
 * Each browser tab keeps its own studio (sessionStorage), so picking a studio or opening a
 * `?studio=` link in one tab never moves another open tab to that studio. The browser-wide
 * copy (localStorage) only gives a brand-new tab its starting studio, the last one picked.
 * A `?studio=` in the address wins and is remembered, so a link can open a given studio.
 */
export function readDevStudioChoice(search: string = typeof window === 'undefined' ? '' : window.location.search): string | null {
  const fromUrl = new URLSearchParams(search).get('studio')?.trim().toLowerCase();
  if (fromUrl) {
    const choice = fromUrl === 'app' || fromUrl === 'platform' ? DEV_PLATFORM_CHOICE : fromUrl;
    if (isValidChoice(choice)) {
      rememberChoice(choice);
      return choice;
    }
  }
  const tabChoice = storage('session')?.getItem(STORAGE_KEY) ?? null;
  if (isValidChoice(tabChoice)) return tabChoice;
  // New tab: start on the last studio picked, then keep it for this tab only.
  const lastChoice = storage('local')?.getItem(STORAGE_KEY) ?? null;
  if (isValidChoice(lastChoice)) {
    storage('session')?.setItem(STORAGE_KEY, lastChoice);
    return lastChoice;
  }
  return null;
}

/** Picks a studio (or the platform pages, or nothing) for this tab and reloads onto `path`. */
export function chooseDevStudio(choice: string | null, path = '/'): void {
  if (choice) rememberChoice(choice);
  else {
    storage('session')?.removeItem(STORAGE_KEY);
    storage('local')?.removeItem(STORAGE_KEY);
  }
  window.location.assign(path);
}

/** A page of another studio: its own address, or on the dev website the same address with ?studio=. */
export function studioPageUrl(subdomain: string, path: string): string {
  if (!isDevPickerActive()) return `${tenantOrigin(subdomain)}${path}`;
  const url = new URL(path, window.location.origin);
  url.searchParams.set('studio', subdomain);
  return url.toString();
}

/**
 * The dev website or a local dev build: never the live site. Testing-only switches (such as the
 * Takbull test keys) exist only here.
 */
export function isDevSite(): boolean {
  return isDevStudioPickerOn() || import.meta.env.DEV === true;
}
