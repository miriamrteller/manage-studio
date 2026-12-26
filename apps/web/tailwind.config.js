/** A theme token as a Tailwind colour that still takes /opacity modifiers. */
function withAlpha(token) {
  return ({ opacityValue }) =>
    opacityValue === undefined || opacityValue === '1' || /^var\(--tw-/.test(opacityValue)
      ? `var(${token})`
      : `color-mix(in srgb, var(${token}) calc(${opacityValue} * 100%), transparent)`;
}

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: 'var(--color-primary)',
        'primary-hover': 'var(--color-primary-hover)',
        'primary-active': 'var(--color-primary-active)',
        secondary: 'var(--color-secondary)',
        'secondary-hover': 'var(--color-secondary-hover)',
        'secondary-active': 'var(--color-secondary-active)',
        'on-primary': 'var(--color-on-primary-fill)',
        'on-secondary': 'var(--color-on-secondary)',
        accent: 'var(--color-secondary)',
        error: 'var(--color-error)',
        warning: 'var(--color-warning)',
        success: 'var(--color-success)',
        info: 'var(--color-info)',
        // Tailwind's gray-* (≈600 uses) resolve to the tenant-tinted neutral
        // scale from deriveSoftTheme(), which is built on the same base greys.
        // Opacity modifiers (gray-500/50) are not supported on these.
        // Common design-system names (text-muted-foreground, border-border,
        // bg-card, text-destructive, text-primary-foreground ...) used across
        // the app. Each one points at the app's own token, so it follows the
        // studio's colours. Before 26 Dec 2026 these names were missing here,
        // so Tailwind made no CSS for them and they did nothing: a button with
        // bg-primary text-primary-foreground showed dark writing on the brand
        // colour. withAlpha keeps modifiers like bg-muted/40 working.
        foreground: withAlpha('--color-text-primary'),
        'muted-foreground': withAlpha('--color-text-muted'),
        'primary-foreground': withAlpha('--color-on-primary-fill'),
        background: withAlpha('--color-surface-primary'),
        card: withAlpha('--surface-card'),
        muted: withAlpha('--color-neutral-100'),
        destructive: withAlpha('--color-error'),
        border: withAlpha('--color-border-default'),
        input: withAlpha('--color-border-default'),
        ring: withAlpha('--color-primary-ink'),
        gray: Object.fromEntries(
          [50, 100, 200, 300, 400, 500, 600, 700, 800, 900].map((n) => [n, `var(--color-neutral-${n})`]),
        ),
      },
      // Brand colour used as TEXT, rings or outlines goes through the derived
      // "ink" (deriveSoftTheme): the tenant colour, darkened only as far as
      // needed for 4.5:1. Fills (bg-primary, border-primary) keep the raw brand.
      textColor: {
        primary: 'var(--color-primary-ink)',
        secondary: 'var(--color-accent-ink)',
        accent: 'var(--color-accent-ink)',
      },
      // Solid brand fills go through the derived fill: the brand itself
      // unless no text colour reaches 4.5:1 on it. on-primary follows it.
      backgroundColor: {
        primary: 'var(--color-primary-fill)',
        'primary-hover': 'var(--color-primary-fill-hover)',
        'primary-active': 'var(--color-primary-fill-active)',
      },
      ringColor: {
        primary: 'var(--color-primary-ink)',
      },
      outlineColor: {
        primary: 'var(--color-primary-ink)',
      },
      // NOTE (DL-DESIGN-001): the spec's original plan mapped these onto the
      // *default* Tailwind spacing keys (0-10). This codebase uses stock
      // Tailwind spacing (p-4, px-3, py-2, gap-4, mb-6, ...) in ~1,750 places
      // across the app, so overriding keys 0-10 would silently change nearly
      // every padding/margin/gap value site-wide (e.g. p-4 goes from 1rem to
      // 0.75rem). That is a sweeping visual regression, not a polish. Instead
      // the 8pt-grid tokens are exposed under a non-colliding `sp-*` prefix
      // so new/updated components can opt in without touching existing ones.
      spacing: {
        'sp-0': 'var(--spacing-0)',
        'sp-1': 'var(--spacing-1)',
        'sp-2': 'var(--spacing-2)',
        'sp-3': 'var(--spacing-3)',
        'sp-4': 'var(--spacing-4)',
        'sp-5': 'var(--spacing-5)',
        'sp-6': 'var(--spacing-6)',
        'sp-7': 'var(--spacing-7)',
        'sp-8': 'var(--spacing-8)',
        'sp-9': 'var(--spacing-9)',
        'sp-10': 'var(--spacing-10)',
      },
      fontFamily: {
        sans: ['var(--font-family-sans)'],
        hebrew: ['var(--font-family-hebrew)'],
      },
    },
  },
  plugins: [
    require('tailwindcss-rtl'),
  ],
}
